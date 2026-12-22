import path from 'node:path';
import { execSync } from 'node:child_process';
import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Prisma } from '@prisma/client';
import { AppModule } from '../../src/app.module';
import { findTemplate, templateStats } from '@pmtool/shared-types';
import { AiQuotaService } from '../../src/modules/ai/ai-quota.service';
import { GoogleClient } from '../../src/modules/auth/google-client';
import { MailService } from '../../src/modules/mail/mail.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { ReportsService } from '../../src/modules/reports/reports.service';
import { SprintsService } from '../../src/modules/sprints/sprints.service';
import { addDaysKey } from '../../src/modules/reports/report-math';
import { vnDateKey } from '../../src/modules/gamification/streak-date.util';
import { hashLinkCode } from '../../src/modules/telegram/link-code.util';
import { FinanceService } from '../../src/modules/finance/finance.service';

/**
 * Full-stack integration tests against a real, ephemeral Postgres
 * (Testcontainers) and the actual Nest HTTP pipeline — guards, the
 * tenant-scoping Prisma extension, and the AsyncLocalStorage request
 * context included. Unit tests already cover business-logic edge cases
 * (cycle detection, severity scoring, ...) with a mocked Prisma; this
 * suite instead proves the two invariants that only show up when the
 * whole stack is wired together: cross-tenant isolation and RBAC.
 */
let container: StartedPostgreSqlContainer;
let app: INestApplication;

const API_PREFIX = '/api/v1';

function uniqueSuffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

async function registerUser(
  fullName: string,
): Promise<{ accessToken: string; email: string }> {
  const email = `${uniqueSuffix()}@example.com`;
  const res = await request(app.getHttpServer())
    .post(`${API_PREFIX}/auth/register`)
    .send({ email, password: 'Password123', fullName })
    .expect(201);
  return { accessToken: res.body.data.accessToken, email };
}

async function createOrg(
  accessToken: string,
  name: string,
): Promise<{ id: string; slug: string }> {
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${uniqueSuffix()}`;
  const res = await request(app.getHttpServer())
    .post(`${API_PREFIX}/organizations`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name, slug })
    .expect(201);
  return res.body.data;
}

/** The organization's default expense categories by their former fixed code (created on first read). */
async function financeCategoryIds(
  accessToken: string,
  orgSlug: string,
): Promise<Record<string, string>> {
  const res = await request(app.getHttpServer())
    .get(`${API_PREFIX}/organizations/${orgSlug}/finance/categories`)
    .set('Authorization', `Bearer ${accessToken}`)
    .expect(200);
  const codes = [
    'LABOR',
    'EQUIPMENT',
    'OUTSOURCING',
    'SOFTWARE',
    'TRAVEL',
    'OTHER',
  ];
  return Object.fromEntries(
    (res.body.data as { id: string }[]).map((c, i) => [codes[i], c.id]),
  );
}

async function createProject(
  accessToken: string,
  orgSlug: string,
  key: string,
): Promise<{ id: string; key: string }> {
  const res = await request(app.getHttpServer())
    .post(`${API_PREFIX}/organizations/${orgSlug}/projects`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ key, name: `${key} Project` })
    .expect(201);
  return res.body.data;
}

/** Invites a fresh user into `orgSlug` with `role` and has them accept — used to get a real, non-OWNER role for RBAC tests. */
async function inviteAndAccept(
  inviterAccessToken: string,
  orgSlug: string,
  role: 'ADMIN' | 'PM' | 'MEMBER' | 'VIEWER',
  fullName: string,
): Promise<{ accessToken: string; email: string }> {
  const invitee = await registerUser(fullName);
  const invite = await request(app.getHttpServer())
    .post(`${API_PREFIX}/organizations/${orgSlug}/invites`)
    .set('Authorization', `Bearer ${inviterAccessToken}`)
    .send({ email: invitee.email, role })
    .expect(201);
  await request(app.getHttpServer())
    .post(`${API_PREFIX}/invites/accept`)
    .set('Authorization', `Bearer ${invitee.accessToken}`)
    .send({ token: invite.body.data.rawToken })
    .expect(200);
  return invitee;
}

/** Looks up a registered user's id by email — used to build ProjectMember payloads in tests. */
async function getUserId(email: string): Promise<string> {
  const prisma = app.get(PrismaService);
  const user = await prisma.db.user.findUniqueOrThrow({ where: { email } });
  return user.id;
}

const fakeGoogle = {
  enabled: true,
  redirectUri: 'http://localhost:3001/api/v1/auth/google/callback',
  authUrl: (state: string) =>
    `https://accounts.example.test/auth?state=${state}`,
  exchange: async (code: string) => {
    if (code === 'boom') throw new Error('token exchange failed');
    const [email, name, verified] = code.split('|');
    return {
      sub: `sub-${email}`,
      email: email!.toLowerCase(),
      emailVerified: verified !== 'unverified',
      name: name ?? null,
      picture: null,
    };
  },
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();

  // A deliberately tiny connection pool: code that needs a second connection while a transaction holds one (and other
  // requests do the same) deadlocks here at a handful of concurrent requests instead of only in production under load.
  process.env.DATABASE_URL = `${container.getConnectionUri()}?connection_limit=4`;
  process.env.REDIS_URL = 'redis://localhost:6379'; // not connected to in Phase 1
  process.env.JWT_ACCESS_SECRET =
    'integration-test-access-secret-at-least-32-chars';
  process.env.JWT_REFRESH_SECRET =
    'integration-test-refresh-secret-at-least-32-chars';
  process.env.CORS_ORIGIN = 'http://localhost:3000';
  process.env.NODE_ENV = 'test';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'integration-test-webhook-secret';
  // A fixed key so employees' identity numbers can be stored (and checked to be stored encrypted).
  process.env.PII_ENCRYPTION_KEY = 'ab'.repeat(32);
  // TELEGRAM_BOT_TOKEN is deliberately left unset: it disables the
  // real Telegram HTTP calls (webhook registration on boot, and the
  // link-code endpoint, which needs a live getMe call) — those aren't
  // reachable from this sandboxed environment. The webhook secret check
  // and code-consumption logic below don't depend on the bot token.

  execSync('pnpm exec prisma migrate deploy', {
    cwd: path.resolve(__dirname, '../..'),
    env: process.env,
    stdio: 'inherit',
  });

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    // Google is never called for real: a code is "email|name|verified" and decodes to that profile.
    .overrideProvider(GoogleClient)
    .useValue(fakeGoogle)
    .compile();
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  await app.init();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await container?.stop();
});

describe('Health', () => {
  it('answers liveness and readiness (readiness checks the database) without authentication', async () => {
    await request(app.getHttpServer()).get(`${API_PREFIX}/health`).expect(200);
    const ready = await request(app.getHttpServer())
      .get(`${API_PREFIX}/health/ready`)
      .expect(200);
    expect(ready.body.status ?? ready.body.data?.status).toBe('ok');
  });
});

describe('Auth flow', () => {
  it('registers, then authenticates subsequent requests with the access token', async () => {
    const { accessToken, email } = await registerUser('Auth Flow Tester');

    const me = await request(app.getHttpServer())
      .get(`${API_PREFIX}/auth/me`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(me.body.data.email).toBe(email);
  });

  it('rejects requests with no access token', async () => {
    await request(app.getHttpServer()).get(`${API_PREFIX}/auth/me`).expect(401);
  });

  it('"remember me" decides whether the refresh cookie outlives the browser, and refreshing keeps that choice', async () => {
    const { email } = await registerUser('Remember Me');
    const login = (remember?: boolean) =>
      request(app.getHttpServer())
        .post(`${API_PREFIX}/auth/login`)
        .send({ email, password: 'Password123', remember })
        .expect(200);
    const refreshCookie = (res: request.Response) =>
      ([] as string[])
        .concat(res.headers['set-cookie'] ?? [])
        .find((c) => c.startsWith('refresh_token='))!;

    // Ticked (or not sent): a dated cookie about 30 days out.
    const remembered = refreshCookie(await login());
    expect(remembered).toMatch(/Expires=/);
    const expires = new Date(/Expires=([^;]+)/.exec(remembered)![1]!);
    expect(expires.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);

    // Unticked: a session cookie with no date, and its rotation stays one.
    const session = refreshCookie(await login(false));
    expect(session).not.toMatch(/Expires=|Max-Age=/);
    const rotated = await request(app.getHttpServer())
      .post(`${API_PREFIX}/auth/refresh`)
      .set('Cookie', session.split(';')[0]!)
      .expect(200);
    expect(refreshCookie(rotated)).not.toMatch(/Expires=|Max-Age=/);
  });
});

describe('Tenant isolation', () => {
  it('a member of org A cannot read org A data through org B credentials, and vice versa', async () => {
    const ownerA = await registerUser('Owner A');
    const orgA = await createOrg(ownerA.accessToken, 'Org A');
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${orgA.slug}/projects`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ key: 'ALPH', name: 'Alpha Project' })
      .expect(201);

    const ownerB = await registerUser('Owner B');
    const orgB = await createOrg(ownerB.accessToken, 'Org B');

    // B has a valid JWT and a real org of their own, but is not a member of org A.
    const crossTenantRead = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${orgA.slug}/projects`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`);
    expect(crossTenantRead.status).toBe(403);

    // And the reverse holds too.
    const reverseRead = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${orgB.slug}/projects`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`);
    expect(reverseRead.status).toBe(403);

    // Each owner can still read their own org's projects.
    const ownRead = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${orgA.slug}/projects`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(ownRead.body.data).toHaveLength(1);
    expect(ownRead.body.data[0].key).toBe('ALPH');
  });
});

describe('RBAC enforcement', () => {
  it('a MEMBER cannot create a project, but the inviting OWNER can', async () => {
    const owner = await registerUser('RBAC Owner');
    const org = await createOrg(owner.accessToken, 'RBAC Org');

    const member = await registerUser('RBAC Member');

    const invite = await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: member.email, role: 'MEMBER' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/invites/accept`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ token: invite.body.data.rawToken })
      .expect(200);

    const memberCreateAttempt = await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ key: 'BETA', name: 'Beta Project' });
    expect(memberCreateAttempt.status).toBe(403);

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'BETA', name: 'Beta Project' })
      .expect(201);
  });
});

describe('Gamification', () => {
  it('completing a task awards points that show up on the leaderboard', async () => {
    const owner = await registerUser('Gamification Owner');
    const org = await createOrg(owner.accessToken, 'Gamification Org');
    const project = await createProject(owner.accessToken, org.slug, 'GAM');

    const createTaskRes = await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Integration test task' })
      .expect(201);
    const taskId = createTaskRes.body.data.id;

    await request(app.getHttpServer())
      .patch(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks/${taskId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status: 'DONE' })
      .expect(200);

    const leaderboard = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/gamification/leaderboard`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(leaderboard.body.data).toHaveLength(1);
    // 5 (task_created) + 10 (task_completed)
    expect(leaderboard.body.data[0]).toMatchObject({
      totalPoints: 15,
      currentStreakDays: 1,
      rank: 1,
    });
  });

  it('lists a member who has never scored anything at 0 points, not omitted', async () => {
    const owner = await registerUser('Leaderboard Owner');
    const org = await createOrg(owner.accessToken, 'Leaderboard Org');
    const idleMember = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Idle Member',
    );

    const leaderboard = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/gamification/leaderboard`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(leaderboard.body.data).toHaveLength(2);
    const idleEntry = leaderboard.body.data.find(
      (e: { fullName: string }) => e.fullName === 'Idle Member',
    );
    expect(idleEntry).toMatchObject({ totalPoints: 0, currentStreakDays: 0 });
    expect(idleMember.email).toBeTruthy();
  });
});

describe('Quests', () => {
  it('completes the due-today, due-this-week, and progress-update quests, then the login quest, awarding each bonus exactly once', async () => {
    const owner = await registerUser('Quests Owner');
    const org = await createOrg(owner.accessToken, 'Quests Org');
    const project = await createProject(owner.accessToken, org.slug, 'QST');
    const ownerId = await getUserId(owner.email);

    const createTaskRes = await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      // Due "right now" so it always lands inside both today's and this
      // week's VN-calendar window, regardless of what time this runs.
      .send({
        title: 'Due today task',
        dueDate: new Date().toISOString(),
        assigneeId: ownerId,
      })
      .expect(201);
    const taskId = createTaskRes.body.data.id;

    await request(app.getHttpServer())
      .patch(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks/${taskId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ percentComplete: 50 })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.percentComplete).toBe(50);
      });

    await request(app.getHttpServer())
      .patch(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks/${taskId}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status: 'DONE' })
      .expect(200);

    const questsRes = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/gamification/quests`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const byKey = (key: string) =>
      questsRes.body.data.find((q: { questKey: string }) => q.questKey === key);
    expect(byKey('DAILY_DUE_TASKS')).toMatchObject({
      progress: 1,
      target: 1,
      completed: true,
      points: 15,
    });
    expect(byKey('WEEKLY_DUE_TASKS')).toMatchObject({
      progress: 1,
      target: 1,
      completed: true,
      points: 30,
    });
    expect(byKey('DAILY_PROGRESS_UPDATE')).toMatchObject({
      progress: 1,
      target: 1,
      completed: true,
      points: 5,
    });
    expect(byKey('DAILY_LOGIN')).toMatchObject({ completed: false });

    // 5 (task_created) + 5 (progress update) + 10 (task_completed) + 15 (daily due) + 30 (weekly due)
    let leaderboard = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/gamification/leaderboard`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(leaderboard.body.data[0].totalPoints).toBe(65);

    // Logging in (not registering — the account already exists) triggers the login quest.
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: owner.email, password: 'Password123' })
      .expect(200);

    leaderboard = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/gamification/leaderboard`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(leaderboard.body.data[0].totalPoints).toBe(70); // +5 DAILY_LOGIN

    // A second login the same day, and a second quests read, must not double-award anything.
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: owner.email, password: 'Password123' })
      .expect(200);
    await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/gamification/quests`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    leaderboard = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/gamification/leaderboard`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(leaderboard.body.data[0].totalPoints).toBe(70);
  });

  it('lists the due-task quests with target 0 (and awards nothing) when nothing is due', async () => {
    const owner = await registerUser('No Quests Owner');
    const org = await createOrg(owner.accessToken, 'No Quests Org');

    const res = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/gamification/quests`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const byKey = (key: string) =>
      res.body.data.find((q: { questKey: string }) => q.questKey === key);
    expect(res.body.data).toHaveLength(4);
    expect(byKey('DAILY_DUE_TASKS')).toMatchObject({
      target: 0,
      completed: false,
    });
    expect(byKey('WEEKLY_DUE_TASKS')).toMatchObject({
      target: 0,
      completed: false,
    });
  });
});

describe('Deliverables and milestones', () => {
  it('runs a deliverable through submit and PM sign-off, and rolls it up on its milestone', async () => {
    const pm = await registerUser('Deliverable PM');
    const org = await createOrg(pm.accessToken, 'Deliverable Org');
    const member = await inviteAndAccept(
      pm.accessToken,
      org.slug,
      'MEMBER',
      'Deliverable Member',
    );
    const project = await createProject(pm.accessToken, org.slug, 'DLV');
    const other = await createProject(pm.accessToken, org.slug, 'OTH');
    const proj = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const asPm = { Authorization: `Bearer ${pm.accessToken}` };
    const asMember = { Authorization: `Bearer ${member.accessToken}` };
    const due = new Date(Date.now() + 5 * 86400000).toISOString();

    // A milestone is a task: start is forced to equal due, and it needs a due date.
    await request(app.getHttpServer())
      .post(`${proj}/tasks`)
      .set(asPm)
      .send({ title: 'Mốc không ngày', isMilestone: true })
      .expect(400);
    const milestone = await request(app.getHttpServer())
      .post(`${proj}/tasks`)
      .set(asPm)
      .send({
        title: 'Bàn giao GĐ1',
        isMilestone: true,
        dueDate: due,
        startDate: new Date(Date.now() - 86400000).toISOString(),
      })
      .expect(201);
    expect(milestone.body.data.isMilestone).toBe(true);
    expect(milestone.body.data.startDate).toBe(milestone.body.data.dueDate);
    const otherTask = await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${other.key}/tasks`,
      )
      .set(asPm)
      .send({ title: 'Việc dự án khác' })
      .expect(201);

    // A deliverable can't point at a task from another project.
    await request(app.getHttpServer())
      .post(`${proj}/deliverables`)
      .set(asMember)
      .send({ name: 'Sai dự án', taskId: otherTask.body.data.id })
      .expect(400);

    const created = await request(app.getHttpServer())
      .post(`${proj}/deliverables`)
      .set(asMember)
      .send({
        name: 'Báo cáo GĐ1',
        acceptanceCriteria: 'Đủ 3 chương',
        taskId: milestone.body.data.id,
      })
      .expect(201);
    const id = created.body.data.id;
    expect(created.body.data).toMatchObject({
      status: 'PLANNED',
      task: { isMilestone: true },
    });

    // Can't be reviewed before it's submitted.
    await request(app.getHttpServer())
      .post(`${proj}/deliverables/${id}/accept`)
      .set(asPm)
      .expect(409);
    await request(app.getHttpServer())
      .post(`${proj}/deliverables/${id}/submit`)
      .set(asMember)
      .expect(200);

    // A MEMBER can submit but not sign off; rejection needs a reason.
    await request(app.getHttpServer())
      .post(`${proj}/deliverables/${id}/accept`)
      .set(asMember)
      .expect(403);
    await request(app.getHttpServer())
      .post(`${proj}/deliverables/${id}/reject`)
      .set(asPm)
      .send({})
      .expect(400);
    const rejected = await request(app.getHttpServer())
      .post(`${proj}/deliverables/${id}/reject`)
      .set(asPm)
      .send({ reason: 'Thiếu chương 3' })
      .expect(200);
    expect(rejected.body.data).toMatchObject({
      status: 'REJECTED',
      rejectionReason: 'Thiếu chương 3',
    });

    // Rework and resubmit, then accept.
    await request(app.getHttpServer())
      .post(`${proj}/deliverables/${id}/submit`)
      .set(asMember)
      .expect(200);
    const accepted = await request(app.getHttpServer())
      .post(`${proj}/deliverables/${id}/accept`)
      .set(asPm)
      .expect(200);
    expect(accepted.body.data).toMatchObject({
      status: 'ACCEPTED',
      rejectionReason: null,
      reviewedBy: { fullName: 'Deliverable PM' },
    });

    const rollup = await request(app.getHttpServer())
      .get(`${proj}/milestones`)
      .set(asPm)
      .expect(200);
    expect(rollup.body.data).toHaveLength(1);
    expect(rollup.body.data[0]).toMatchObject({
      title: 'Bàn giao GĐ1',
      deliverablesTotal: 1,
      deliverablesAccepted: 1,
      isOverdue: false,
    });

    // Editing the accepted deliverable's content withdraws the sign-off, and the milestone count drops.
    const edited = await request(app.getHttpServer())
      .patch(`${proj}/deliverables/${id}`)
      .set(asMember)
      .send({ name: 'Báo cáo GĐ1 (v2)' })
      .expect(200);
    expect(edited.body.data).toMatchObject({
      status: 'IN_PROGRESS',
      reviewedAt: null,
    });
    const after = await request(app.getHttpServer())
      .get(`${proj}/milestones`)
      .set(asPm)
      .expect(200);
    expect(after.body.data[0]).toMatchObject({
      deliverablesTotal: 1,
      deliverablesAccepted: 0,
    });
  });

  it('keeps deliverables and milestones tenant-isolated', async () => {
    const ownerA = await registerUser('Deliv Owner A');
    const orgA = await createOrg(ownerA.accessToken, 'Deliv Org A');
    const projA = await createProject(ownerA.accessToken, orgA.slug, 'DLA');
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${orgA.slug}/projects/${projA.key}/deliverables`,
      )
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Bí mật' })
      .expect(201);

    const ownerB = await registerUser('Deliv Owner B');
    await createOrg(ownerB.accessToken, 'Deliv Org B');
    for (const path of ['deliverables', 'milestones']) {
      await request(app.getHttpServer())
        .get(
          `${API_PREFIX}/organizations/${orgA.slug}/projects/${projA.key}/${path}`,
        )
        .set('Authorization', `Bearer ${ownerB.accessToken}`)
        .expect(403);
    }
  });

  it('turning a task into a milestone snaps its start to the due date', async () => {
    const owner = await registerUser('Promote Owner');
    const org = await createOrg(owner.accessToken, 'Promote Org');
    const project = await createProject(owner.accessToken, org.slug, 'PRM');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`;
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const start = new Date(Date.now() - 3 * 86400000).toISOString();
    const due = new Date(Date.now() + 3 * 86400000).toISOString();
    const task = await request(app.getHttpServer())
      .post(base)
      .set(auth)
      .send({ title: 'Việc thường', startDate: start, dueDate: due })
      .expect(201);
    expect(task.body.data.isMilestone).toBe(false);

    const promoted = await request(app.getHttpServer())
      .patch(`${base}/${task.body.data.id}`)
      .set(auth)
      .send({ isMilestone: true })
      .expect(200);
    expect(promoted.body.data.startDate).toBe(promoted.body.data.dueDate);

    // Moving a milestone's due date drags its start along.
    const newDue = new Date(Date.now() + 10 * 86400000).toISOString();
    const moved = await request(app.getHttpServer())
      .patch(`${base}/${task.body.data.id}`)
      .set(auth)
      .send({ dueDate: newDue })
      .expect(200);
    expect(moved.body.data.startDate).toBe(moved.body.data.dueDate);
    expect(new Date(moved.body.data.dueDate).toISOString()).toBe(newDue);

    // A milestone can't lose its due date.
    await request(app.getHttpServer())
      .patch(`${base}/${task.body.data.id}`)
      .set(auth)
      .send({ dueDate: null })
      .expect(400);
  });
});

describe('Task duplicate', () => {
  it('copies a task and its whole subtree, preserving fields and assignees but not the original dependency/comment history', async () => {
    const owner = await registerUser('Dup Owner');
    const org = await createOrg(owner.accessToken, 'Dup Org');
    const helper = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Dup Helper',
    );
    const helperId = await getUserId(helper.email);
    const project = await createProject(owner.accessToken, org.slug, 'DUP');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`;
    const auth = { Authorization: `Bearer ${owner.accessToken}` };

    const parent = await request(app.getHttpServer())
      .post(base)
      .set(auth)
      .send({
        title: 'Gói việc gốc',
        description: 'Mô tả gốc',
        priority: 'HIGH',
        assigneeId: helperId,
      })
      .expect(201);

    const child = await request(app.getHttpServer())
      .post(base)
      .set(auth)
      .send({ title: 'Việc con', parentTaskId: parent.body.data.id })
      .expect(201);

    const copy = await request(app.getHttpServer())
      .post(`${base}/${parent.body.data.id}/duplicate`)
      .set(auth)
      .expect(201);
    expect(copy.body.data.title).toBe('Gói việc gốc (bản sao)');
    expect(copy.body.data.id).not.toBe(parent.body.data.id);
    expect(copy.body.data.priority).toBe('HIGH');
    expect(copy.body.data.assignees[0]?.id).toBe(helperId);
    expect(copy.body.data.parentTaskId).toBe(parent.body.data.parentTaskId);

    const copyDetail = await request(app.getHttpServer())
      .get(`${base}/${copy.body.data.id}`)
      .set(auth)
      .expect(200);
    expect(copyDetail.body.data.description).toBe('Mô tả gốc');

    const children = await request(app.getHttpServer())
      .get(`${base}?parentTaskId=${copy.body.data.id}`)
      .set(auth)
      .expect(200);
    expect(children.body.data).toHaveLength(1);
    expect(children.body.data[0].title).toBe('Việc con');
    expect(children.body.data[0].id).not.toBe(child.body.data.id);

    // The original subtree is untouched.
    const originalChildren = await request(app.getHttpServer())
      .get(`${base}?parentTaskId=${parent.body.data.id}`)
      .set(auth)
      .expect(200);
    expect(originalChildren.body.data).toHaveLength(1);
    expect(originalChildren.body.data[0].id).toBe(child.body.data.id);

    // Both the copied parent and its copied child get their own "created" history entry, same as any
    // other task — toTaskHistory only ever surfaces 'created'/'updated', so a distinct 'duplicated'
    // action would silently vanish from the history tab instead.
    const parentHistory = await request(app.getHttpServer())
      .get(`${base}/${copy.body.data.id}/history`)
      .set(auth)
      .expect(200);
    expect(parentHistory.body.data[0].action).toBe('created');
    const childHistory = await request(app.getHttpServer())
      .get(`${base}/${children.body.data[0].id}/history`)
      .set(auth)
      .expect(200);
    expect(childHistory.body.data[0].action).toBe('created');
  });
});

describe('Task history', () => {
  it('records what changed on each edit, skips no-ops, and keeps other tasks out', async () => {
    const owner = await registerUser('History Owner');
    const org = await createOrg(owner.accessToken, 'History Org');
    const helper = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'History Helper',
    );
    const ownerId = await getUserId(owner.email);
    const helperId = await getUserId(helper.email);
    const project = await createProject(owner.accessToken, org.slug, 'HST');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`;
    const auth = { Authorization: `Bearer ${owner.accessToken}` };

    const task = await request(app.getHttpServer())
      .post(base)
      .set(auth)
      .send({ title: 'Việc có lịch sử', assigneeId: ownerId })
      .expect(201);
    const id = task.body.data.id;
    const other = await request(app.getHttpServer())
      .post(base)
      .set(auth)
      .send({ title: 'Việc khác' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`${base}/${other.body.data.id}`)
      .set(auth)
      .send({ status: 'DONE' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`${base}/${id}`)
      .set(auth)
      .send({ status: 'IN_PROGRESS', percentComplete: 40 })
      .expect(200);
    // Resending the same values changes nothing and must not add an entry.
    await request(app.getHttpServer())
      .patch(`${base}/${id}`)
      .set(auth)
      .send({ status: 'IN_PROGRESS', percentComplete: 40 })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`${base}/${id}`)
      .set(auth)
      .send({ assigneeId: helperId, supporterIds: [ownerId] })
      .expect(200);

    // Activity rows are written after the response is sent, so wait for all three.
    let res = await request(app.getHttpServer())
      .get(`${base}/${id}/history`)
      .set(auth)
      .expect(200);
    for (let i = 0; i < 40 && res.body.data.length < 3; i++) {
      await new Promise((r) => setTimeout(r, 100));
      res = await request(app.getHttpServer())
        .get(`${base}/${id}/history`)
        .set(auth)
        .expect(200);
    }
    const entries = res.body.data as {
      action: string;
      actor: { fullName: string };
      changes: any[];
    }[];
    // Newest first: reassignment, then status/progress, then creation.
    expect(entries.map((e) => e.action)).toEqual([
      'updated',
      'updated',
      'created',
    ]);
    expect(entries[0]!.changes).toEqual([
      { field: 'assignee', from: 'History Owner', to: 'History Helper' },
      { field: 'supporters', added: ['History Owner'], removed: [] },
    ]);
    expect(entries[1]!.changes).toEqual([
      { field: 'status', from: 'TODO', to: 'IN_PROGRESS' },
      { field: 'percentComplete', from: 0, to: 40 },
    ]);
    expect(entries[1]!.actor.fullName).toBe('History Owner');

    // Another org's member can't read it.
    const stranger = await registerUser('History Stranger');
    await createOrg(stranger.accessToken, 'History Stranger Org');
    await request(app.getHttpServer())
      .get(`${base}/${id}/history`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(403);
  });
});

describe('WBS, scope statement and dictionary', () => {
  it('enforces the node-type hierarchy, keeps a dictionary per task, gates scope approval, and builds the scope map', async () => {
    const owner = await registerUser('Wbs Owner');
    const org = await createOrg(owner.accessToken, 'Wbs Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Wbs Member',
    );
    const project = await createProject(owner.accessToken, org.slug, 'WBS');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const http = () => request(app.getHttpServer());
    const create = (body: Record<string, unknown>) =>
      http().post(`${base}/tasks`).set(auth).send(body);

    const phase = (
      await create({ title: 'Giai đoạn 1', nodeType: 'PHASE' }).expect(201)
    ).body.data;
    expect(phase.nodeType).toBe('PHASE');

    // Unspecified means activity; the WBS tab sends the level it wants.
    const plain = (
      await create({ title: 'Việc thường', parentTaskId: phase.id }).expect(201)
    ).body.data;
    expect(plain.nodeType).toBe('ACTIVITY');
    const deliverable = (
      await create({
        title: 'Giao phẩm A',
        nodeType: 'DELIVERABLE',
        parentTaskId: phase.id,
      }).expect(201)
    ).body.data;
    expect(deliverable.nodeType).toBe('DELIVERABLE');

    // A phase cannot live inside a deliverable.
    await create({
      title: 'Sai cấp',
      nodeType: 'PHASE',
      parentTaskId: deliverable.id,
    }).expect(400);

    const wp = (
      await create({
        title: 'Gói 1',
        nodeType: 'WORK_PACKAGE',
        parentTaskId: deliverable.id,
      }).expect(201)
    ).body.data;
    expect(wp.nodeType).toBe('WORK_PACKAGE');
    const activity = (
      await create({ title: 'Hoạt động 1', parentTaskId: wp.id }).expect(201)
    ).body.data;
    expect(activity.nodeType).toBe('ACTIVITY');

    // Retyping must still fit under the parent and above the children.
    await http()
      .patch(`${base}/tasks/${wp.id}`)
      .set(auth)
      .send({ nodeType: 'ACTIVITY' })
      .expect(400);
    await http()
      .patch(`${base}/tasks/${wp.id}`)
      .set(auth)
      .send({ nodeType: 'PHASE' })
      .expect(400);

    // Adding a child under a plain activity promotes it to a work package.
    const subActivity = (
      await create({ title: 'Việc con', parentTaskId: activity.id }).expect(201)
    ).body.data;
    expect(subActivity.nodeType).toBe('ACTIVITY');
    const promoted = await http()
      .get(`${base}/tasks/${activity.id}`)
      .set(auth)
      .expect(200);
    expect(promoted.body.data.nodeType).toBe('WORK_PACKAGE');

    // WBS dictionary: empty, then upserted, then updated in place.
    const dict = `${base}/wbs/${wp.id}/dictionary`;
    expect((await http().get(dict).set(auth).expect(200)).body.data).toBeNull();
    const saved = await http()
      .put(dict)
      .set(auth)
      .send({ scopeDescription: 'Khảo sát', costEstimate: 1200 })
      .expect(200);
    expect(saved.body.data.scopeDescription).toBe('Khảo sát');
    expect(saved.body.data.costEstimate).toBe(1200);
    const updated = await http()
      .put(dict)
      .set(auth)
      .send({ acceptanceCriteria: 'Được duyệt' })
      .expect(200);
    expect(updated.body.data.scopeDescription).toBe('Khảo sát');
    expect(updated.body.data.acceptanceCriteria).toBe('Được duyệt');
    // A dictionary of a task outside this project is not addressable.
    await http()
      .get(`${base}/wbs/does-not-exist/dictionary`)
      .set(auth)
      .expect(404);

    // Scope statement: a MEMBER can read but not edit/approve; editing an approved one reverts it.
    expect(
      (await http().get(`${base}/scope`).set(auth).expect(200)).body.data,
    ).toBeNull();
    const memberAuth = { Authorization: `Bearer ${member.accessToken}` };
    await http().get(`${base}/scope`).set(memberAuth).expect(200);
    await http()
      .put(`${base}/scope`)
      .set(memberAuth)
      .send({ inScope: 'x' })
      .expect(403);
    await http()
      .put(`${base}/scope`)
      .set(auth)
      .send({ inScope: 'Làm A', outOfScope: 'Không làm B' })
      .expect(200);
    await http().post(`${base}/scope/approve`).set(memberAuth).expect(403);
    const approved = await http()
      .post(`${base}/scope/approve`)
      .set(auth)
      .expect(201);
    expect(approved.body.data.status).toBe('APPROVED');
    const reverted = await http()
      .put(`${base}/scope`)
      .set(auth)
      .send({ inScope: 'Làm A và C' })
      .expect(200);
    expect(reverted.body.data.status).toBe('DRAFT');
    expect(reverted.body.data.outOfScope).toBe('Không làm B');

    // Scope map: chain, WBS codes and coverage.
    const map = (await http().get(`${base}/scope-map`).set(auth).expect(200))
      .body.data;
    const node = (id: string) =>
      map.nodes.find((n: { id: string }) => n.id === id);
    expect(node(deliverable.id).code).toBe('1.2');
    expect(node(wp.id).code).toBe('1.2.1');
    expect(node(wp.id).hasDictionary).toBe(true);
    const offenders = (key: string) =>
      map.checks.find((c: { key: string }) => c.key === key).offenders;
    expect(offenders('deliverableWithoutRecord')).toContain(deliverable.id);
    expect(offenders('workPackageWithoutDictionary')).toContain(activity.id);
    expect(offenders('workPackageWithoutDictionary')).not.toContain(wp.id);

    // Tenant isolation.
    const other = await registerUser('Wbs Other');
    await createOrg(other.accessToken, 'Wbs Other Org');
    for (const path of ['scope', 'scope-map', `wbs/${wp.id}/dictionary`]) {
      await http()
        .get(`${base}/${path}`)
        .set('Authorization', `Bearer ${other.accessToken}`)
        .expect(403);
    }
  });
});

describe('Role-based access matrix', () => {
  type Role = 'OWNER' | 'ADMIN' | 'PM' | 'MEMBER' | 'VIEWER';
  const ALL: Role[] = ['OWNER', 'ADMIN', 'PM', 'MEMBER', 'VIEWER'];
  const EDITORS: Role[] = ['OWNER', 'ADMIN', 'PM', 'MEMBER'];
  const MANAGERS: Role[] = ['OWNER', 'ADMIN', 'PM'];
  const SPONSORS: Role[] = ['OWNER', 'ADMIN'];

  it('every role can do exactly what the permission table says, and an outsider can do nothing', async () => {
    const owner = await registerUser('Matrix Owner');
    const org = await createOrg(owner.accessToken, 'Matrix Org');
    const tokens: Record<Role, string> = {
      OWNER: owner.accessToken,
      ADMIN: (
        await inviteAndAccept(
          owner.accessToken,
          org.slug,
          'ADMIN',
          'Matrix Admin',
        )
      ).accessToken,
      PM: (
        await inviteAndAccept(owner.accessToken, org.slug, 'PM', 'Matrix PM')
      ).accessToken,
      MEMBER: (
        await inviteAndAccept(
          owner.accessToken,
          org.slug,
          'MEMBER',
          'Matrix Member',
        )
      ).accessToken,
      VIEWER: (
        await inviteAndAccept(
          owner.accessToken,
          org.slug,
          'VIEWER',
          'Matrix Viewer',
        )
      ).accessToken,
    };
    const outsider = await registerUser('Matrix Outsider');
    await createOrg(outsider.accessToken, 'Matrix Outsider Org');

    const project = await createProject(owner.accessToken, org.slug, 'MTX');
    const orgBase = `${API_PREFIX}/organizations/${org.slug}`;
    const base = `${orgBase}/projects/${project.key}`;
    const ownerAuth = { Authorization: `Bearer ${owner.accessToken}` };
    const http = () => request(app.getHttpServer());

    const task = (
      await http()
        .post(`${base}/tasks`)
        .set(ownerAuth)
        .send({ title: 'Seed' })
        .expect(201)
    ).body.data;
    const deliverable = (
      await http()
        .post(`${base}/deliverables`)
        .set(ownerAuth)
        .send({ name: 'Seed' })
        .expect(201)
    ).body.data;
    await http()
      .put(`${base}/scope`)
      .set(ownerAuth)
      .send({ inScope: 'x' })
      .expect(200);
    await http()
      .put(`${base}/charter`)
      .set(ownerAuth)
      .send({ purpose: 'x' })
      .expect(200);

    type Case = {
      name: string;
      method: 'get' | 'post' | 'put' | 'patch';
      path: string;
      body?: object;
      allowed: Role[];
    };
    const cases: Case[] = [
      // Reads: every member of the organization, viewers included.
      {
        name: 'read tasks',
        method: 'get',
        path: `${base}/tasks`,
        allowed: ALL,
      },
      {
        name: 'read scope',
        method: 'get',
        path: `${base}/scope`,
        allowed: ALL,
      },
      {
        name: 'read scope map',
        method: 'get',
        path: `${base}/scope-map`,
        allowed: ALL,
      },
      {
        name: 'read deliverables',
        method: 'get',
        path: `${base}/deliverables`,
        allowed: ALL,
      },
      {
        name: 'read activity feed',
        method: 'get',
        path: `${orgBase}/activity`,
        allowed: ALL,
      },
      {
        name: 'read members',
        method: 'get',
        path: `${orgBase}/members`,
        allowed: ALL,
      },
      // Day-to-day work: everyone but viewers.
      {
        name: 'create task',
        method: 'post',
        path: `${base}/tasks`,
        body: { title: 'x' },
        allowed: EDITORS,
      },
      {
        name: 'update task',
        method: 'patch',
        path: `${base}/tasks/${task.id}`,
        body: { priority: 'HIGH' },
        allowed: EDITORS,
      },
      {
        name: 'comment',
        method: 'post',
        path: `${base}/tasks/${task.id}/comments`,
        body: { body: 'hi' },
        allowed: EDITORS,
      },
      {
        name: 'log a risk',
        method: 'post',
        path: `${base}/risks`,
        body: { type: 'RISK', title: 'r', probability: 2, impact: 2 },
        allowed: EDITORS,
      },
      {
        name: 'log a document',
        method: 'post',
        path: `${base}/documents`,
        body: { title: 'd', url: 'https://example.test/d' },
        allowed: EDITORS,
      },
      {
        name: 'create deliverable',
        method: 'post',
        path: `${base}/deliverables`,
        body: { name: 'x' },
        allowed: EDITORS,
      },
      {
        name: 'submit deliverable',
        method: 'post',
        path: `${base}/deliverables/${deliverable.id}/submit`,
        allowed: EDITORS,
      },
      {
        name: 'write WBS dictionary',
        method: 'put',
        path: `${base}/wbs/${task.id}/dictionary`,
        body: { scopeDescription: 'x' },
        allowed: EDITORS,
      },
      // Management artifacts: PM and above.
      {
        name: 'edit charter',
        method: 'put',
        path: `${base}/charter`,
        body: { purpose: 'y' },
        allowed: MANAGERS,
      },
      {
        name: 'edit scope',
        method: 'put',
        path: `${base}/scope`,
        body: { inScope: 'y' },
        allowed: MANAGERS,
      },
      {
        name: 'add stakeholder',
        method: 'post',
        path: `${base}/stakeholders`,
        body: { fullName: 's' },
        allowed: MANAGERS,
      },
      {
        name: 'edit project',
        method: 'patch',
        path: base,
        body: { description: 'z' },
        allowed: MANAGERS,
      },
      {
        name: 'create project',
        method: 'post',
        path: `${orgBase}/projects`,
        body: { key: 'ZZ', name: 'Z' },
        allowed: MANAGERS,
      },
      {
        name: 'accept deliverable',
        method: 'post',
        path: `${base}/deliverables/${deliverable.id}/accept`,
        allowed: MANAGERS,
      },
      // Sign-off and organization admin.
      {
        name: 'approve charter',
        method: 'post',
        path: `${base}/charter/approve`,
        allowed: SPONSORS,
      },
      {
        name: 'approve scope',
        method: 'post',
        path: `${base}/scope/approve`,
        allowed: SPONSORS,
      },
      {
        name: 'invite a member',
        method: 'post',
        path: `${orgBase}/invites`,
        body: { email: 'x@example.test', role: 'VIEWER' },
        allowed: SPONSORS,
      },
      {
        name: 'rename organization',
        method: 'patch',
        path: orgBase,
        body: { name: 'Matrix Org' },
        allowed: SPONSORS,
      },
    ];

    const failures: string[] = [];
    for (const c of cases) {
      for (const role of ALL) {
        const res = await http()
          [c.method](c.path)
          .set('Authorization', `Bearer ${tokens[role]}`)
          .send(c.body ?? {});
        const denied = res.status === 403;
        const allowed = c.allowed.includes(role);
        // An allowed role must actually succeed (409 = a valid action in the wrong state).
        const brokenAllowed =
          allowed && res.status >= 400 && res.status !== 409;
        if (allowed === denied || brokenAllowed) {
          failures.push(
            `${c.name} as ${role}: got ${res.status}, expected ${allowed ? 'success' : '403'}`,
          );
        }
      }
      const out = await http()
        [c.method](c.path)
        .set('Authorization', `Bearer ${outsider.accessToken}`)
        .send(c.body ?? {});
      if (out.status !== 403)
        failures.push(`${c.name} as outsider: got ${out.status}, expected 403`);
    }
    expect(failures).toEqual([]);

    // Deleting a deliverable erases its sign-off trail: reviewers only.
    await http()
      .delete(`${base}/deliverables/${deliverable.id}`)
      .set('Authorization', `Bearer ${tokens.MEMBER}`)
      .expect(403);
    await http()
      .delete(`${base}/deliverables/${deliverable.id}`)
      .set('Authorization', `Bearer ${tokens.PM}`)
      .expect(200);
  });

  it("a role held on one project cannot be used to reach another project's records", async () => {
    const owner = await registerUser('Cross Owner');
    const org = await createOrg(owner.accessToken, 'Cross Org');
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Cross Viewer',
    );
    const viewerId = await getUserId(viewer.email);
    const projA = await createProject(owner.accessToken, org.slug, 'CRA');
    const projB = await createProject(owner.accessToken, org.slug, 'CRB');
    const http = () => request(app.getHttpServer());
    const asOwner = { Authorization: `Bearer ${owner.accessToken}` };
    const asViewer = { Authorization: `Bearer ${viewer.accessToken}` };
    const url = (key: string, path: string) =>
      `${API_PREFIX}/organizations/${org.slug}/projects/${key}/${path}`;

    // The viewer is promoted to PM on project A only.
    await http()
      .post(url(projA.key, 'members'))
      .set(asOwner)
      .send({ userId: viewerId, role: 'PM' })
      .expect(201);

    const risk = (
      await http()
        .post(url(projB.key, 'risks'))
        .set(asOwner)
        .send({ type: 'RISK', title: 'B risk', probability: 2, impact: 2 })
        .expect(201)
    ).body.data;
    const task = (
      await http()
        .post(url(projB.key, 'tasks'))
        .set(asOwner)
        .send({ title: 'B task' })
        .expect(201)
    ).body.data;
    const doc = (
      await http()
        .post(url(projB.key, 'documents'))
        .set(asOwner)
        .send({ title: 'B doc', url: 'https://example.test/b' })
        .expect(201)
    ).body.data;

    // Through project A's URL the viewer is PM — but B's records are not A's.
    await http()
      .patch(url(projA.key, `risks/${risk.id}`))
      .set(asViewer)
      .send({ title: 'hijack' })
      .expect(404);
    await http()
      .delete(url(projA.key, `risks/${risk.id}`))
      .set(asViewer)
      .expect(404);
    await http()
      .patch(url(projA.key, `tasks/${task.id}`))
      .set(asViewer)
      .send({ title: 'hijack' })
      .expect(404);
    await http()
      .delete(url(projA.key, `tasks/${task.id}`))
      .set(asViewer)
      .expect(404);
    await http()
      .patch(url(projA.key, `documents/${doc.id}`))
      .set(asViewer)
      .send({ name: 'hijack' })
      .expect(404);
    await http()
      .get(url(projA.key, `tasks/${task.id}`))
      .set(asViewer)
      .expect(404);

    // Through project B's own URL the viewer is still just a viewer.
    await http()
      .patch(url(projB.key, `risks/${risk.id}`))
      .set(asViewer)
      .send({ title: 'hijack' })
      .expect(403);

    // Nothing changed, and the owner still reaches them normally.
    const after = await http()
      .get(url(projB.key, `tasks/${task.id}`))
      .set(asOwner)
      .expect(200);
    expect(after.body.data.title).toBe('B task');
  });

  it('an ADMIN cannot demote or remove the OWNER', async () => {
    const owner = await registerUser('Escalation Owner');
    const org = await createOrg(owner.accessToken, 'Escalation Org');
    const admin = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'ADMIN',
      'Escalation Admin',
    );
    const members = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const list = members.body.data as {
      id: string;
      role: string;
      user: { email: string };
    }[];
    const ownerRow = list.find((m) => m.user.email === owner.email)!;
    const adminRow = list.find((m) => m.user.email === admin.email)!;
    const url = (id: string) =>
      `${API_PREFIX}/organizations/${org.slug}/members/${id}`;
    const asAdmin = { Authorization: `Bearer ${admin.accessToken}` };

    // An ADMIN cannot make anyone an OWNER (only an OWNER can).
    await request(app.getHttpServer())
      .patch(url(adminRow.id))
      .set(asAdmin)
      .send({ role: 'OWNER' })
      .expect(403);
    await request(app.getHttpServer())
      .patch(url(ownerRow.id))
      .set(asAdmin)
      .send({ role: 'MEMBER' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(url(ownerRow.id))
      .set(asAdmin)
      .expect(403);

    // An OWNER can hand the role over, after which the new owner may remove the old one.
    await request(app.getHttpServer())
      .patch(url(adminRow.id))
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'OWNER' })
      .expect(200);
    await request(app.getHttpServer())
      .delete(url(ownerRow.id))
      .set(asAdmin)
      .expect(200);
  });

  it('refuses to assign work to, or name as owner, someone outside the organization', async () => {
    const owner = await registerUser('Foreign Owner');
    const org = await createOrg(owner.accessToken, 'Foreign Org');
    const project = await createProject(owner.accessToken, org.slug, 'FRN');
    const outsider = await registerUser('Foreign Outsider');
    await createOrg(outsider.accessToken, 'Foreign Outsider Org');
    const outsiderId = await getUserId(outsider.email);
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const http = () => request(app.getHttpServer());

    await http()
      .post(`${base}/tasks`)
      .set(auth)
      .send({ title: 'x', assigneeId: outsiderId })
      .expect(400);
    await http()
      .post(`${base}/tasks`)
      .set(auth)
      .send({ title: 'x', supporterIds: [outsiderId] })
      .expect(400);
    const task = (
      await http()
        .post(`${base}/tasks`)
        .set(auth)
        .send({ title: 'ok' })
        .expect(201)
    ).body.data;
    await http()
      .patch(`${base}/tasks/${task.id}`)
      .set(auth)
      .send({ assigneeId: outsiderId })
      .expect(400);
    await http()
      .post(`${base}/deliverables`)
      .set(auth)
      .send({ name: 'd', ownerId: outsiderId })
      .expect(400);
    await http()
      .post(`${base}/risks`)
      .set(auth)
      .send({
        type: 'RISK',
        title: 'r',
        probability: 1,
        impact: 1,
        ownerId: outsiderId,
      })
      .expect(400);
    await http()
      .put(`${base}/charter`)
      .set(auth)
      .send({ projectManagerId: outsiderId })
      .expect(400);
  });
});

describe('Free-tier cost controls', () => {
  it('caps AI calls per organization per day, and counts each organization separately', async () => {
    const ownerA = await registerUser('Quota Owner A');
    const orgA = await createOrg(ownerA.accessToken, 'Quota Org A');
    const ownerB = await registerUser('Quota Owner B');
    const orgB = await createOrg(ownerB.accessToken, 'Quota Org B');
    const quota = app.get(AiQuotaService);
    const idOf = async (slug: string) =>
      (
        await app
          .get(PrismaService)
          .db.organization.findUniqueOrThrow({ where: { slug } })
      ).id;
    const a = await idOf(orgA.slug);
    const b = await idOf(orgB.slug);

    // vitest.integration.config.mts sets AI_DAILY_LIMIT_PER_ORG=3.
    for (let i = 1; i <= 3; i++) expect((await quota.consume(a)).used).toBe(i);
    await expect(quota.consume(a)).rejects.toMatchObject({ status: 429 });
    expect((await quota.consume(b)).used).toBe(1);

    // A new Vietnam day starts a fresh allowance.
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    expect((await quota.consume(a, tomorrow)).used).toBe(1);
  });

  it('limits how many organizations one account may own', async () => {
    const owner = await registerUser('Many Orgs Owner');
    for (let i = 1; i <= 5; i++)
      await createOrg(owner.accessToken, `Cap Org ${i}`);
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Cap Org 6', slug: `cap-org-6-${Date.now()}` })
      .expect(403);
  });
});

describe('Password reset and email verification', () => {
  const http = () => request(app.getHttpServer());
  const tokenFrom = (mail: { text: string }) =>
    /token=([a-f0-9]+)/.exec(mail.text)![1]!;
  const mailsTo = (to: string) =>
    app.get(MailService).outbox.filter((m) => m.to === to);
  // The sign-up email is sent after the response, so wait for it to land.
  const waitForMail = async (to: string) => {
    for (let i = 0; i < 50 && mailsTo(to).length === 0; i++)
      await new Promise((r) => setTimeout(r, 50));
    return mailsTo(to);
  };

  it('emails a verification link on sign-up and marks the account verified when it is followed', async () => {
    const user = await registerUser('Verify Me');
    const me = () =>
      http()
        .get(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200);
    expect((await me()).body.data.emailVerified).toBe(false);

    const [mail] = await waitForMail(user.email);
    expect(mail!.subject).toContain('Xác minh');
    const token = tokenFrom(mail!);

    await http()
      .post(`${API_PREFIX}/auth/verify-email`)
      .send({ token: 'nope' })
      .expect(400);
    await http()
      .post(`${API_PREFIX}/auth/verify-email`)
      .send({ token })
      .expect(200);
    expect((await me()).body.data.emailVerified).toBe(true);
    // A link works once.
    await http()
      .post(`${API_PREFIX}/auth/verify-email`)
      .send({ token })
      .expect(400);
    // Nothing more to send once verified.
    const again = await http()
      .post(`${API_PREFIX}/auth/resend-verification`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(again.body.data.alreadyVerified).toBe(true);
  });

  it('resets a forgotten password once, ends old sessions, and never reveals whether an email has an account', async () => {
    const user = await registerUser('Forgot Pass');
    const before = mailsTo('nobody-here@example.test').length;

    // Unknown email: same answer, no email.
    await http()
      .post(`${API_PREFIX}/auth/forgot-password`)
      .send({ email: 'nobody-here@example.test' })
      .expect(200);
    expect(mailsTo('nobody-here@example.test').length).toBe(before);

    await http()
      .post(`${API_PREFIX}/auth/forgot-password`)
      .send({ email: user.email })
      .expect(200);
    const resetMail = mailsTo(user.email).find((m) =>
      m.subject.includes('Đặt lại'),
    )!;
    const token = tokenFrom(resetMail);

    // The new password must satisfy the same rules as registration.
    await http()
      .post(`${API_PREFIX}/auth/reset-password`)
      .send({ token, password: 'weak' })
      .expect(400);
    await http()
      .post(`${API_PREFIX}/auth/reset-password`)
      .send({ token, password: 'BrandNew123' })
      .expect(200);

    await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: user.email, password: 'Password123' })
      .expect(401);
    await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: user.email, password: 'BrandNew123' })
      .expect(200);
    // The link is single-use.
    await http()
      .post(`${API_PREFIX}/auth/reset-password`)
      .send({ token, password: 'Another123' })
      .expect(400);

    // Following the emailed link also proves the address.
    const login = await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: user.email, password: 'BrandNew123' })
      .expect(200);
    expect(login.body.data.user.emailVerified).toBe(true);
  });

  it('a newer reset link voids the older one', async () => {
    const user = await registerUser('Two Links');
    await http()
      .post(`${API_PREFIX}/auth/forgot-password`)
      .send({ email: user.email })
      .expect(200);
    await http()
      .post(`${API_PREFIX}/auth/forgot-password`)
      .send({ email: user.email })
      .expect(200);
    const [first, second] = mailsTo(user.email).filter((m) =>
      m.subject.includes('Đặt lại'),
    );
    await http()
      .post(`${API_PREFIX}/auth/reset-password`)
      .send({ token: tokenFrom(first!), password: 'Newer1234' })
      .expect(400);
    await http()
      .post(`${API_PREFIX}/auth/reset-password`)
      .send({ token: tokenFrom(second!), password: 'Newer1234' })
      .expect(200);
  });

  it('emails an invitation while still returning the link', async () => {
    const owner = await registerUser('Invite Mail Owner');
    const org = await createOrg(owner.accessToken, 'Invite Mail Org');
    const invitee = await registerUser('Invite Mail Guest');
    const res = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: invitee.email, role: 'MEMBER' })
      .expect(201);
    expect(res.body.data.rawToken).toBeTruthy();
    const mail = mailsTo(invitee.email).find(
      (m) =>
        m.subject.includes('Invite Mail Org') || m.subject.includes('Lời mời'),
    )!;
    expect(mail.text).toContain(`token=${res.body.data.rawToken}`);
    expect(mail.text).toContain('Invite Mail Owner');
  });
});

describe('Privacy: export and account deletion', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('exports a person their own data and an organization its workspace (owners/admins only)', async () => {
    const owner = await registerUser('Export Owner');
    const org = await createOrg(owner.accessToken, 'Export Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Export Member',
    );
    const project = await createProject(owner.accessToken, org.slug, 'EXP');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const task = (
      await http()
        .post(`${base}/tasks`)
        .set(asUser(owner))
        .send({
          title: 'Việc cần xuất',
          assigneeId: await getUserId(member.email),
        })
        .expect(201)
    ).body.data;
    await http()
      .post(`${base}/tasks/${task.id}/comments`)
      .set(asUser(member))
      .send({ body: 'Bình luận của member' })
      .expect(201);

    const mine = (
      await http()
        .get(`${API_PREFIX}/users/me/export`)
        .set(asUser(member))
        .expect(200)
    ).body.data;
    expect(mine.profile.email).toBe(member.email);
    expect(JSON.stringify(mine)).not.toContain('passwordHash');
    expect(mine.organizations).toEqual([
      { name: 'Export Org', slug: org.slug, role: 'MEMBER' },
    ]);
    expect(mine.assignedTasks.map((t: { title: string }) => t.title)).toContain(
      'Việc cần xuất',
    );
    expect(mine.comments).toHaveLength(1);

    const orgUrl = `${API_PREFIX}/organizations/${org.slug}/export`;
    await http().get(orgUrl).set(asUser(member)).expect(403);
    const all = (await http().get(orgUrl).set(asUser(owner)).expect(200)).body
      .data;
    expect(all.organization.slug).toBe(org.slug);
    expect(all.tasks.map((t: { title: string }) => t.title)).toContain(
      'Việc cần xuất',
    );
    expect(all.comments[0].author.email).toBe(member.email);
    expect(all.members.map((m: { email: string }) => m.email).sort()).toEqual(
      [owner.email, member.email].sort(),
    );
    expect(JSON.stringify(all)).not.toContain('passwordHash');

    const stranger = await registerUser('Export Stranger');
    await createOrg(stranger.accessToken, 'Export Stranger Org');
    await http().get(orgUrl).set(asUser(stranger)).expect(403);
  });

  it('lets only an OWNER delete an organization, with their password, taking all its data along', async () => {
    const owner = await registerUser('Org Delete Owner');
    const org = await createOrg(owner.accessToken, 'Org To Delete');
    const admin = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'ADMIN',
      'Org Delete Admin',
    );
    const project = await createProject(owner.accessToken, org.slug, 'ODL');
    await http()
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`,
      )
      .set(asUser(owner))
      .send({ title: 'Sẽ biến mất' })
      .expect(201);
    const url = `${API_PREFIX}/organizations/${org.slug}`;

    await http()
      .delete(url)
      .set(asUser(admin))
      .send({ password: 'Password123' })
      .expect(403);
    await http()
      .delete(url)
      .set(asUser(owner))
      .send({ password: 'WrongPass123' })
      .expect(403);
    await http()
      .delete(url)
      .set(asUser(owner))
      .send({ password: 'Password123' })
      .expect(204);

    const prisma = app.get(PrismaService);
    expect(
      await prisma.db.organization.count({ where: { slug: org.slug } }),
    ).toBe(0);
    expect(
      await prisma.db.task.count({ where: { title: 'Sẽ biến mất' } }),
    ).toBe(0);
    await http().get(url).set(asUser(owner)).expect(404);
  });

  it('erases an account: needs the password, refuses to orphan a shared organization, keeps what others rely on', async () => {
    const owner = await registerUser('Erase Owner');
    const org = await createOrg(owner.accessToken, 'Erase Shared Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Erase Member',
    );
    const project = await createProject(owner.accessToken, org.slug, 'ERS');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const task = (
      await http()
        .post(`${base}/tasks`)
        .set(asUser(owner))
        .send({ title: 'Việc chung' })
        .expect(201)
    ).body.data;
    await http()
      .post(`${base}/tasks/${task.id}/comments`)
      .set(asUser(member))
      .send({ body: 'Tôi sẽ rời đi' })
      .expect(201);

    const del = (u: { accessToken: string }, password: string) =>
      http().delete(`${API_PREFIX}/users/me`).set(asUser(u)).send({ password });

    // Wrong password: refused.
    await del(member, 'WrongPass123').expect(403);
    // The only OWNER of an organization that still has other people cannot leave it headless.
    await del(owner, 'Password123').expect(409);

    // A plain member can leave; their comment stays, attributed to the placeholder name.
    await del(member, 'Password123').expect(204);
    await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: member.email, password: 'Password123' })
      .expect(401);
    const comments = (
      await http()
        .get(`${base}/tasks/${task.id}/comments`)
        .set(asUser(owner))
        .expect(200)
    ).body.data;
    expect(comments).toHaveLength(1);
    expect(comments[0].author.fullName).toBe('Người dùng đã xoá');
    const members = (
      await http()
        .get(`${API_PREFIX}/organizations/${org.slug}/members`)
        .set(asUser(owner))
        .expect(200)
    ).body.data;
    expect(members).toHaveLength(1);

    // Now the owner is alone, so deleting the account deletes the organization with it.
    const ownerId = await getUserId(owner.email);
    await del(owner, 'Password123').expect(204);
    const prisma = app.get(PrismaService);
    expect(
      await prisma.db.organization.count({ where: { slug: org.slug } }),
    ).toBe(0);
    const row = await prisma.db.user.findUniqueOrThrow({
      where: { email: `deleted-${ownerId}@deleted.invalid` },
    });
    expect(row.fullName).toBe('Người dùng đã xoá');
    // The address is free again.
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/auth/register`)
      .send({
        email: owner.email,
        password: 'Password123',
        fullName: 'Back Again',
      })
      .expect(201);
  });
});

describe('Change password', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('rejects the wrong current password, then changes it and revokes every other session but the one that changed it', async () => {
    const user = await registerUser('Change Pw');

    // A second, concurrent session (e.g. another device/browser) before the password is touched.
    const otherSession = await request(app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: user.email, password: 'Password123' })
      .expect(200);
    const otherCookie = otherSession.headers['set-cookie'];

    await http()
      .post(`${API_PREFIX}/auth/change-password`)
      .set(asUser(user))
      .send({
        currentPassword: 'WrongPassword1',
        newPassword: 'BrandNewPass456',
      })
      .expect(400);

    await http()
      .post(`${API_PREFIX}/auth/change-password`)
      .set(asUser(user))
      .send({ currentPassword: 'Password123', newPassword: 'BrandNewPass456' })
      .expect(200);

    // Old password no longer works; new one does.
    await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: user.email, password: 'Password123' })
      .expect(401);
    await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: user.email, password: 'BrandNewPass456' })
      .expect(200);

    // The *other* session's refresh token was revoked...
    await http()
      .post(`${API_PREFIX}/auth/refresh`)
      .set('Cookie', otherCookie)
      .expect(401);
    // ...but the session that performed the change is untouched: its own access token still works
    // (no re-login needed), confirmed via a plain authenticated call.
    await http().get(`${API_PREFIX}/auth/me`).set(asUser(user)).expect(200);
  });

  it('lets a Google-only account set its first password without a current one', async () => {
    const user = await registerUser('Google Only');
    await app.get(PrismaService).db.user.update({
      where: { email: user.email },
      data: { hasPassword: false },
    });

    await http()
      .post(`${API_PREFIX}/auth/change-password`)
      .set(asUser(user))
      .send({ newPassword: 'FirstRealPass789' })
      .expect(200);

    const me = (
      await http().get(`${API_PREFIX}/auth/me`).set(asUser(user)).expect(200)
    ).body.data;
    expect(me.hasPassword).toBe(true);
    await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: user.email, password: 'FirstRealPass789' })
      .expect(200);
  });
});

describe('Project templates', () => {
  it('starts a project from a template: scope, WBS with dictionary, milestones, records and risks, with a clean coverage report', async () => {
    const owner = await registerUser('Template Owner');
    const org = await createOrg(owner.accessToken, 'Template Org');
    const http = () => request(app.getHttpServer());
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const stats = templateStats(findTemplate('software')!);

    const created = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set(auth)
      .send({
        key: 'TPL',
        name: 'Từ mẫu',
        templateId: 'software',
        locale: 'vi',
        startDate: '2026-09-21T05:00:00.000Z',
      })
      .expect(201);
    expect(created.body.data.startDate).toBeTruthy();
    expect(created.body.data.targetEndDate).toBeTruthy();

    const base = `${API_PREFIX}/organizations/${org.slug}/projects/TPL`;
    const tasks = (await http().get(`${base}/tasks`).set(auth).expect(200)).body
      .data as {
      humanKey: string;
      nodeType: string;
      isMilestone: boolean;
      dueDate: string;
    }[];
    const total =
      stats.phases +
      stats.deliverables +
      stats.workPackages +
      stats.activities +
      stats.milestones;
    expect(tasks).toHaveLength(total);
    expect(tasks.filter((t) => t.isMilestone)).toHaveLength(stats.milestones);
    expect(tasks.every((t) => t.dueDate)).toBe(true);
    const scope = (await http().get(`${base}/scope`).set(auth).expect(200)).body
      .data;
    expect(scope.status).toBe('DRAFT');
    expect(scope.inScope).toContain('Phân tích yêu cầu');

    const deliverables = (
      await http().get(`${base}/deliverables`).set(auth).expect(200)
    ).body.data;
    expect(deliverables).toHaveLength(stats.deliverables);
    const risks = (await http().get(`${base}/risks`).set(auth).expect(200)).body
      .data;
    expect(risks).toHaveLength(stats.risks);

    // Every template gap check that a template can satisfy is satisfied.
    const map = (await http().get(`${base}/scope-map`).set(auth).expect(200))
      .body.data;
    const failing = (key: string) =>
      map.checks.find((c: { key: string }) => c.key === key).offenders;
    expect(failing('workPackageWithoutActivity')).toEqual([]);
    expect(failing('workPackageWithoutDictionary')).toEqual([]);
    expect(failing('deliverableWithoutCriteria')).toEqual([]);
    expect(failing('deliverableWithoutRecord')).toEqual([]);
    expect(failing('activityOutsideWorkPackage')).toEqual([]);
    expect(failing('milestoneWithoutDeliverable')).toEqual([]);
    expect(failing('singleChildParent')).toEqual([]);

    // Keys run TPL-1..TPL-n with no gaps, so the next task continues the sequence.
    const next = await http()
      .post(`${base}/tasks`)
      .set(auth)
      .send({ title: 'Việc mới' })
      .expect(201);
    expect(next.body.data.humanKey).toBe(`TPL-${total + 1}`);
  });

  it('rejects an unknown template and builds English content on request', async () => {
    const owner = await registerUser('Template En');
    const org = await createOrg(owner.accessToken, 'Template En Org');
    const http = () => request(app.getHttpServer());
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const url = `${API_PREFIX}/organizations/${org.slug}/projects`;

    await http()
      .post(url)
      .set(auth)
      .send({ key: 'NOPE', name: 'x', templateId: 'does-not-exist' })
      .expect(400);
    await http()
      .post(url)
      .set(auth)
      .send({ key: 'EVT', name: 'Event', templateId: 'event', locale: 'en' })
      .expect(201);
    const tasks = (await http().get(`${url}/EVT/tasks`).set(auth).expect(200))
      .body.data as { title: string }[];
    expect(tasks.some((t) => t.title === 'Event plan')).toBe(true);
  });
});

describe('Getting-started checklist', () => {
  it('ticks steps off from what the organization actually has', async () => {
    const owner = await registerUser('Onboard Owner');
    const org = await createOrg(owner.accessToken, 'Onboard Org');
    const http = () => request(app.getHttpServer());
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const get = async () =>
      (
        await http()
          .get(`${API_PREFIX}/organizations/${org.slug}/dashboard/onboarding`)
          .set(auth)
          .expect(200)
      ).body.data as {
        steps: { key: string; done: boolean }[];
        completed: boolean;
        projectKey: string | null;
      };
    const done = (r: { steps: { key: string; done: boolean }[] }) =>
      r.steps.filter((s) => s.done).map((s) => s.key);

    const fresh = await get();
    expect(done(fresh)).toEqual([]);
    expect(fresh.projectKey).toBeNull();

    // A template project brings a project, tasks, scope/WBS and deliverables in one go.
    await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set(auth)
      .send({ key: 'ONB', name: 'Onboarding', templateId: 'software' })
      .expect(201);
    const afterTemplate = await get();
    expect(done(afterTemplate)).toEqual([
      'createProject',
      'addTasks',
      'defineScope',
      'addDeliverable',
    ]);
    expect(afterTemplate.projectKey).toBe('ONB');
    expect(afterTemplate.completed).toBe(false);

    // A pending invitation counts as inviting a teammate.
    await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set(auth)
      .send({ email: 'someone@example.test', role: 'MEMBER' })
      .expect(201);
    const all = await get();
    expect(all.completed).toBe(true);

    // Another organization's checklist is not readable.
    const other = await registerUser('Onboard Other');
    await createOrg(other.accessToken, 'Onboard Other Org');
    await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/dashboard/onboarding`)
      .set({ Authorization: `Bearer ${other.accessToken}` })
      .expect(403);
  });
});

describe('Task CSV import and export', () => {
  it('round-trips a WBS through CSV into another project, keeping hierarchy, dates and people', async () => {
    const owner = await registerUser('Csv Owner');
    const org = await createOrg(owner.accessToken, 'Csv Org');
    const helper = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Csv Helper',
    );
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Csv Viewer',
    );
    const http = () => request(app.getHttpServer());
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const projects = `${API_PREFIX}/organizations/${org.slug}/projects`;

    await http()
      .post(projects)
      .set(auth)
      .send({
        key: 'SRC',
        name: 'Source',
        templateId: 'software',
        locale: 'vi',
        startDate: '2026-09-21T05:00:00.000Z',
      })
      .expect(201);
    const srcTasks = (
      await http().get(`${projects}/SRC/tasks`).set(auth).expect(200)
    ).body.data as { id: string; title: string }[];
    // Give one task people so they survive the trip.
    await http()
      .patch(`${projects}/SRC/tasks/${srcTasks[5]!.id}`)
      .set(auth)
      .send({
        assigneeId: await getUserId(helper.email),
        supporterIds: [await getUserId(owner.email)],
        description: '=cmd|calc',
      })
      .expect(200);

    const exported = await http()
      .get(`${projects}/SRC/task-csv/export`)
      .set(auth)
      .expect(200);
    expect(exported.headers['content-type']).toContain('text/csv');
    expect(exported.headers['content-disposition']).toContain('SRC-wbs-');
    const csv = exported.text;
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain(helper.email);
    // A description that looks like a formula is defused for spreadsheets.
    expect(csv).toContain("'=cmd|calc");

    await http()
      .post(projects)
      .set(auth)
      .send({ key: 'DST', name: 'Destination' })
      .expect(201);
    const importUrl = `${projects}/DST/task-csv/import`;

    // A viewer may export but not import.
    await http()
      .get(`${projects}/SRC/task-csv/export`)
      .set({ Authorization: `Bearer ${viewer.accessToken}` })
      .expect(200);
    await http()
      .post(importUrl)
      .set({ Authorization: `Bearer ${viewer.accessToken}` })
      .send({ csv })
      .expect(403);

    const dry = (
      await http()
        .post(importUrl)
        .set(auth)
        .send({ csv, dryRun: true })
        .expect(200)
    ).body.data;
    expect(dry.errors).toEqual([]);
    expect(dry.committed).toBe(false);
    expect(dry.valid).toBe(srcTasks.length);
    expect(
      (await http().get(`${projects}/DST/tasks`).set(auth).expect(200)).body
        .data,
    ).toHaveLength(0);

    const done = (
      await http().post(importUrl).set(auth).send({ csv }).expect(200)
    ).body.data;
    expect(done.committed).toBe(true);

    const dstTasks = (
      await http().get(`${projects}/DST/tasks`).set(auth).expect(200)
    ).body.data as {
      title: string;
      humanKey: string;
      nodeType: string;
      parentTaskId: string | null;
      dueDate: string | null;
      assignees: { role: string; fullName: string }[];
      description: string | null;
    }[];
    expect(dstTasks).toHaveLength(srcTasks.length);
    expect(dstTasks.map((t) => t.humanKey).sort()).toEqual(
      Array.from({ length: srcTasks.length }, (_, i) => `DST-${i + 1}`).sort(),
    );
    // Same shape: same titles per type, same number of roots, dates carried over.
    const count = (list: { nodeType: string }[], type: string) =>
      list.filter((t) => t.nodeType === type).length;
    for (const type of ['PHASE', 'DELIVERABLE', 'WORK_PACKAGE', 'ACTIVITY']) {
      expect(count(dstTasks, type)).toBe(
        count(
          (await http().get(`${projects}/SRC/tasks`).set(auth).expect(200)).body
            .data,
          type,
        ),
      );
    }
    expect(dstTasks.filter((t) => t.parentTaskId === null).length).toBe(3);
    expect(dstTasks.every((t) => t.dueDate)).toBe(true);
    const withPeople = dstTasks.find((t) => t.assignees.length === 2)!;
    expect(
      withPeople.assignees.find((a) => a.role === 'PRIMARY')!.fullName,
    ).toBe('Csv Helper');
    // The defused formula is restored to the original text (the list omits descriptions; the task itself has it).
    const detail = (
      await http()
        .get(`${projects}/DST/tasks/${withPeople.id}`)
        .set(auth)
        .expect(200)
    ).body.data;
    expect(detail.description).toBe('=cmd|calc');
  });

  it('reports problems by line number and creates nothing when any line is bad', async () => {
    const owner = await registerUser('Csv Errors');
    const org = await createOrg(owner.accessToken, 'Csv Errors Org');
    const outsider = await registerUser('Csv Outsider');
    const project = await createProject(owner.accessToken, org.slug, 'CER');
    const http = () => request(app.getHttpServer());
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;

    const csv = [
      'title,due,assignee',
      'Hợp lệ,2026-10-01,',
      ',2026-10-02,',
      `Người lạ,,${outsider.email}`,
    ].join('\n');
    const res = (
      await http()
        .post(`${base}/task-csv/import`)
        .set(auth)
        .send({ csv })
        .expect(200)
    ).body.data;
    expect(res.committed).toBe(false);
    expect(res.errors.map((e: { line: number }) => e.line)).toEqual([3, 4]);
    expect(res.valid).toBe(1);
    expect(
      (await http().get(`${base}/tasks`).set(auth).expect(200)).body.data,
    ).toHaveLength(0);

    await http()
      .post(`${base}/task-csv/import`)
      .set(auth)
      .send({ csv: '' })
      .expect(400);
  });
});

describe('Notifications and my tasks', () => {
  it('tells people about assignments, comments and sign-off, privately, and lists their tasks across projects', async () => {
    const owner = await registerUser('Notify Owner');
    const org = await createOrg(owner.accessToken, 'Notify Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Notify Member',
    );
    const memberId = await getUserId(member.email);
    const http = () => request(app.getHttpServer());
    const asOwner = { Authorization: `Bearer ${owner.accessToken}` };
    const asMember = { Authorization: `Bearer ${member.accessToken}` };
    const orgUrl = `${API_PREFIX}/organizations/${org.slug}`;
    const feed = async (who: typeof asOwner) =>
      (await http().get(`${orgUrl}/notifications`).set(who).expect(200)).body
        .data as {
        items: {
          id: string;
          type: string;
          actorName: string;
          entityTitle: string;
          detail: string | null;
          read: boolean;
          projectKey: string;
        }[];
        unreadCount: number;
      };

    const a = await createProject(owner.accessToken, org.slug, 'NTA');
    const b = await createProject(owner.accessToken, org.slug, 'NTB');
    const taskA = (
      await http()
        .post(`${orgUrl}/projects/${a.key}/tasks`)
        .set(asOwner)
        .send({
          title: 'Việc ở A',
          assigneeId: memberId,
          dueDate: '2026-11-02T05:00:00.000Z',
        })
        .expect(201)
    ).body.data;
    await http()
      .post(`${orgUrl}/projects/${b.key}/tasks`)
      .set(asOwner)
      .send({
        title: 'Việc ở B',
        supporterIds: [memberId],
        dueDate: '2026-10-02T05:00:00.000Z',
      })
      .expect(201);
    await http()
      .post(`${orgUrl}/projects/${b.key}/tasks`)
      .set(asOwner)
      .send({ title: 'Không liên quan' })
      .expect(201);

    // The assignee is told once per task, naming who did it; the actor is not told about their own action.
    let mine = await feed(asMember);
    expect(
      mine.items
        .filter((n) => n.type === 'TASK_ASSIGNED')
        .map((n) => n.entityTitle)
        .sort(),
    ).toEqual(['Việc ở A', 'Việc ở B']);
    expect(mine.items[0]!.actorName).toBe('Notify Owner');
    expect(mine.unreadCount).toBe(2);
    expect((await feed(asOwner)).items).toHaveLength(0);

    // A comment reaches the assignee and the task's creator, but not its author.
    await http()
      .post(`${orgUrl}/projects/${a.key}/tasks/${taskA.id}/comments`)
      .set(asOwner)
      .send({ body: 'Nhớ nộp trước thứ Sáu' })
      .expect(201);
    mine = await feed(asMember);
    const comment = mine.items.find((n) => n.type === 'TASK_COMMENT')!;
    expect(comment.detail).toBe('Nhớ nộp trước thứ Sáu');
    await http()
      .post(`${orgUrl}/projects/${a.key}/tasks/${taskA.id}/comments`)
      .set(asMember)
      .send({ body: 'Đã rõ' })
      .expect(201);
    expect((await feed(asOwner)).items.map((n) => n.type)).toEqual([
      'TASK_COMMENT',
    ]);

    // Reassigning notifies only the newly added person.
    await http()
      .patch(`${orgUrl}/projects/${a.key}/tasks/${taskA.id}`)
      .set(asOwner)
      .send({
        supporterIds: [await getUserId(owner.email)],
        assigneeId: memberId,
      })
      .expect(200);
    expect(
      (await feed(asMember)).items.filter((n) => n.type === 'TASK_ASSIGNED'),
    ).toHaveLength(2);

    // Sign-off: submitting tells the reviewers; deciding tells the deliverable's people.
    const del = (
      await http()
        .post(`${orgUrl}/projects/${a.key}/deliverables`)
        .set(asMember)
        .send({ name: 'Báo cáo A' })
        .expect(201)
    ).body.data;
    await http()
      .post(`${orgUrl}/projects/${a.key}/deliverables/${del.id}/submit`)
      .set(asMember)
      .expect(200);
    expect(
      (await feed(asOwner)).items.some(
        (n) =>
          n.type === 'DELIVERABLE_SUBMITTED' && n.entityTitle === 'Báo cáo A',
      ),
    ).toBe(true);
    await http()
      .post(`${orgUrl}/projects/${a.key}/deliverables/${del.id}/reject`)
      .set(asOwner)
      .send({ reason: 'Thiếu phụ lục' })
      .expect(200);
    const rejected = (await feed(asMember)).items.find(
      (n) => n.type === 'DELIVERABLE_REJECTED',
    )!;
    expect(rejected.detail).toBe('Thiếu phụ lục');
    expect(rejected.projectKey).toBe(a.key);

    // Read state is per person and can be flipped one at a time or all at once.
    const before = (await feed(asMember)).unreadCount;
    await http()
      .post(`${orgUrl}/notifications/${rejected.id}/read`)
      .set(asMember)
      .expect(204);
    expect((await feed(asMember)).unreadCount).toBe(before - 1);
    await http()
      .post(`${orgUrl}/notifications/${rejected.id}/read`)
      .set(asOwner)
      .expect(204); // someone else's: no effect
    expect((await feed(asMember)).unreadCount).toBe(before - 1);
    await http()
      .post(`${orgUrl}/notifications/read-all`)
      .set(asMember)
      .expect(204);
    expect((await feed(asMember)).unreadCount).toBe(0);

    // My tasks: both projects, nearest deadline first, only mine, roles included.
    const list = (
      await http().get(`${orgUrl}/my-tasks`).set(asMember).expect(200)
    ).body.data as { title: string; role: string; projectKey: string }[];
    expect(list.map((t) => [t.title, t.role, t.projectKey])).toEqual([
      ['Việc ở B', 'SUPPORT', 'NTB'],
      ['Việc ở A', 'PRIMARY', 'NTA'],
    ]);
    // The owner only supports task A (added in the reassignment above).
    const ownerList = (
      await http().get(`${orgUrl}/my-tasks`).set(asOwner).expect(200)
    ).body.data as { title: string; role: string }[];
    expect(ownerList.map((t) => [t.title, t.role])).toEqual([
      ['Việc ở A', 'SUPPORT'],
    ]);

    // Another organization cannot read any of it.
    const stranger = await registerUser('Notify Stranger');
    await createOrg(stranger.accessToken, 'Notify Stranger Org');
    await http()
      .get(`${orgUrl}/notifications`)
      .set({ Authorization: `Bearer ${stranger.accessToken}` })
      .expect(403);
    await http()
      .get(`${orgUrl}/my-tasks`)
      .set({ Authorization: `Bearer ${stranger.accessToken}` })
      .expect(403);
  });
});

describe('Sign in with Google', () => {
  const WEB = 'http://localhost:3000';
  const api = `${API_PREFIX}/auth/google`;

  /** Runs start → callback with one browser (cookie jar) and returns the callback response. */
  async function signInWith(
    code: string,
    opts: { redirect?: string; stateOverride?: string; remember?: '0' } = {},
  ) {
    const agent = request.agent(app.getHttpServer());
    const started = await agent
      .get(`${api}/start`)
      .query({ redirect: opts.redirect, locale: 'vi', remember: opts.remember })
      .expect(302);
    const state = new URL(started.headers.location!).searchParams.get('state')!;
    const cb = await agent
      .get(`${api}/callback`)
      .query({ code, state: opts.stateOverride ?? state });
    return { agent, started, cb };
  }

  it('signs in without "remember me" when the sign-in page asked for that', async () => {
    const email = `gsession_${Date.now()}@example.com`;
    const refreshCookie = (res: request.Response) =>
      ([] as string[])
        .concat(res.headers['set-cookie'] ?? [])
        .find((c) => c.startsWith('refresh_token='))!;

    const plain = await signInWith(`${email}|Gờ|verified`);
    expect(refreshCookie(plain.cb)).toMatch(/Expires=/);

    const session = await signInWith(`${email}|Gờ|verified`, { remember: '0' });
    expect(refreshCookie(session.cb)).not.toMatch(/Expires=|Max-Age=/);
    const stored = await app.get(PrismaService).db.refreshToken.findFirst({
      where: { user: { email } },
      orderBy: { createdAt: 'desc' },
    });
    expect(stored?.persistent).toBe(false);
  });

  it('reports whether Google sign-in is available', async () => {
    const res = await request(app.getHttpServer())
      .get(`${api}/config`)
      .expect(200);
    expect(res.body.data.enabled).toBe(true);
  });

  it('creates an account on first sign-in, signs in through the refresh cookie, and is idempotent', async () => {
    const email = `gnew_${Date.now()}@example.com`;
    const { agent, started, cb } = await signInWith(
      `${email}|Nguyễn Gờ|verified`,
      { redirect: '/vi/some/page' },
    );
    expect(started.headers.location).toContain(
      'https://accounts.example.test/auth?state=',
    );
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toBe(
      `${WEB}/vi/auth/google-done?redirect=%2Fvi%2Fsome%2Fpage`,
    );

    // The web page then trades the refresh cookie for an access token.
    const session = await agent.post(`${API_PREFIX}/auth/refresh`).expect(200);
    const me = await request(app.getHttpServer())
      .get(`${API_PREFIX}/auth/me`)
      .set('Authorization', `Bearer ${session.body.data.accessToken}`)
      .expect(200);
    expect(me.body.data).toMatchObject({
      email,
      fullName: 'Nguyễn Gờ',
      emailVerified: true,
      hasPassword: false,
    });

    // Signing in again reuses the account.
    await signInWith(`${email}|Tên khác|verified`);
    const count = await app
      .get(PrismaService)
      .db.user.count({ where: { email } });
    expect(count).toBe(1);
  });

  it('links to an existing password account by email and verifies it, without touching its password', async () => {
    const user = await registerUser('Has Password');
    const before = await app
      .get(PrismaService)
      .db.user.findUniqueOrThrow({ where: { email: user.email } });
    expect(before.emailVerifiedAt).toBeNull();

    const { cb } = await signInWith(`${user.email}|Whatever|verified`);
    expect(cb.headers.location).toContain('/vi/auth/google-done');
    const after = await app
      .get(PrismaService)
      .db.user.findUniqueOrThrow({ where: { email: user.email } });
    expect(after.id).toBe(before.id);
    expect(after.emailVerifiedAt).not.toBeNull();
    expect(after.hasPassword).toBe(true);
    expect(after.passwordHash).toBe(before.passwordHash);
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: user.email, password: 'Password123' })
      .expect(200);
  });

  it('refuses a forged state, an unverified Google email, a failed exchange, and never creates the account', async () => {
    const email = `gbad_${Date.now()}@example.com`;
    const prisma = app.get(PrismaService);

    const forged = await signInWith(`${email}|X|verified`, {
      stateOverride: 'not-the-state',
    });
    expect(forged.cb.headers.location).toBe(`${WEB}/vi/login?error=google`);
    const unverified = await signInWith(`${email}|X|unverified`);
    expect(unverified.cb.headers.location).toBe(`${WEB}/vi/login?error=google`);
    const failed = await signInWith('boom');
    expect(failed.cb.headers.location).toBe(`${WEB}/vi/login?error=google`);
    // No cookie at all (callback opened directly): also refused.
    const bare = await request(app.getHttpServer())
      .get(`${api}/callback`)
      .query({ code: `${email}|X|verified`, state: 'x' });
    expect(bare.headers.location).toBe(`${WEB}/vi/login?error=google`);
    expect(await prisma.db.user.count({ where: { email } })).toBe(0);
  });

  it('only follows a same-site relative path after sign-in', async () => {
    const email = `gredir_${Date.now()}@example.com`;
    const { cb } = await signInWith(`${email}|R|verified`, {
      redirect: 'https://evil.example/steal',
    });
    expect(cb.headers.location).toBe(`${WEB}/vi/auth/google-done`);
    const { cb: cb2 } = await signInWith(`${email}|R|verified`, {
      redirect: '//evil.example',
    });
    expect(cb2.headers.location).toBe(`${WEB}/vi/auth/google-done`);
  });

  it('lets a Google-only account delete itself by retyping its email, since it has no password', async () => {
    const email = `gdel_${Date.now()}@example.com`;
    const { agent } = await signInWith(`${email}|Del|verified`);
    const token = (await agent.post(`${API_PREFIX}/auth/refresh`).expect(200))
      .body.data.accessToken as string;
    const auth = { Authorization: `Bearer ${token}` };
    const del = (body: object) =>
      request(app.getHttpServer())
        .delete(`${API_PREFIX}/users/me`)
        .set(auth)
        .send(body);

    await del({ password: 'anything' }).expect(403);
    await del({ confirmEmail: 'someone@else.com' }).expect(403);
    await del({ confirmEmail: email.toUpperCase() }).expect(204);
    expect(
      await app.get(PrismaService).db.user.count({ where: { email } }),
    ).toBe(0);
  });
});

describe('Bulk WBS level change', () => {
  it('re-levels legacy tasks by depth or by choice, validating the whole change and writing all-or-nothing', async () => {
    const owner = await registerUser('Bulk Owner');
    const org = await createOrg(owner.accessToken, 'Bulk Org');
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Bulk Viewer',
    );
    const project = await createProject(owner.accessToken, org.slug, 'BLK');
    const http = () => request(app.getHttpServer());
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const create = async (title: string, parentTaskId?: string) =>
      (
        await http()
          .post(`${base}/tasks`)
          .set(auth)
          .send({ title, parentTaskId })
          .expect(201)
      ).body.data as { id: string; nodeType: string };
    const levels = async () =>
      Object.fromEntries(
        (
          (await http().get(`${base}/tasks`).set(auth).expect(200)).body
            .data as { title: string; nodeType: string }[]
        ).map((t) => [t.title, t.nodeType]),
      );
    const bulk = (body: object, who = auth) =>
      http().post(`${base}/task-bulk/node-type`).set(who).send(body);

    // A legacy-style tree: everything created without levels (all activities, parents promoted).
    const root = await create('Gốc');
    const child = await create('Con', root.id);
    const leaf = await create('Lá', child.id);
    const other = await create('Việc lẻ');
    void leaf;

    // Dry run by depth reports the outcome and writes nothing.
    const dry = (await bulk({ byDepth: true, dryRun: true }).expect(200)).body
      .data;
    expect(dry.committed).toBe(false);
    expect(dry.counts).toEqual({
      PHASE: 1,
      DELIVERABLE: 1,
      WORK_PACKAGE: 0,
      ACTIVITY: 2,
    });
    // (Adding a child promotes an activity to a work package, so the legacy tree starts inconsistent.)
    expect(await levels()).toMatchObject({
      Gốc: 'WORK_PACKAGE',
      Con: 'WORK_PACKAGE',
      Lá: 'ACTIVITY',
      'Việc lẻ': 'ACTIVITY',
    });

    // By depth for real: root=PHASE, child=DELIVERABLE, leaf & loose = ACTIVITY.
    const done = (await bulk({ byDepth: true }).expect(200)).body.data;
    expect(done.committed).toBe(true);
    expect(await levels()).toMatchObject({
      Gốc: 'PHASE',
      Con: 'DELIVERABLE',
      Lá: 'ACTIVITY',
      'Việc lẻ': 'ACTIVITY',
    });
    // Nothing left to change: a second run is a no-op.
    expect((await bulk({ byDepth: true }).expect(200)).body.data).toMatchObject(
      { committed: false, changed: 0 },
    );

    // Explicit choice is validated against parents and children as a whole; a bad one changes nothing.
    const bad = (
      await bulk({ taskIds: [root.id], nodeType: 'ACTIVITY' }).expect(200)
    ).body.data;
    expect(bad.committed).toBe(false);
    expect(bad.errors[0].message).toContain('không thể nằm trong');
    expect(await levels()).toMatchObject({ Gốc: 'PHASE' });

    // A loose task can be moved to any level under no parent; ids from elsewhere are refused.
    expect(
      (await bulk({ taskIds: [other.id], nodeType: 'DELIVERABLE' }).expect(200))
        .body.data.committed,
    ).toBe(true);
    const foreign = (
      await bulk({ taskIds: ['not-mine'], nodeType: 'PHASE' }).expect(200)
    ).body.data;
    expect(foreign.errors[0].message).toContain('không thuộc dự án');

    // Same rules as editing a task: viewers cannot, and the request must say what to do.
    await bulk(
      { byDepth: true },
      { Authorization: `Bearer ${viewer.accessToken}` },
    ).expect(403);
    await bulk({}).expect(400);
  });
});

describe('Task assignees', () => {
  it('keeps exactly one primary assignee, with everyone else as supporters', async () => {
    const owner = await registerUser('Assignee Owner');
    const org = await createOrg(owner.accessToken, 'Assignee Org');
    const helper = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Assignee Helper',
    );
    const other = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Assignee Other',
    );
    const ownerId = await getUserId(owner.email);
    const helperId = await getUserId(helper.email);
    const otherId = await getUserId(other.email);
    const project = await createProject(owner.accessToken, org.slug, 'ASG');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`;
    const auth = { Authorization: `Bearer ${owner.accessToken}` };

    const created = await request(app.getHttpServer())
      .post(base)
      .set(auth)
      // The primary is also (wrongly) listed as a supporter — must collapse to one row.
      .send({
        title: 'Có người phụ trách',
        assigneeId: ownerId,
        supporterIds: [ownerId, helperId],
      })
      .expect(201);
    const roles = (t: { assignees: { id: string; role: string }[] }) =>
      Object.fromEntries(t.assignees.map((a) => [a.id, a.role]));
    expect(roles(created.body.data)).toEqual({
      [ownerId]: 'PRIMARY',
      [helperId]: 'SUPPORT',
    });
    expect(created.body.data.assignees[0].role).toBe('PRIMARY');

    // Changing only the primary keeps the supporters (and the old primary is dropped, not demoted).
    const swapped = await request(app.getHttpServer())
      .patch(`${base}/${created.body.data.id}`)
      .set(auth)
      .send({ assigneeId: otherId })
      .expect(200);
    expect(roles(swapped.body.data)).toEqual({
      [otherId]: 'PRIMARY',
      [helperId]: 'SUPPORT',
    });

    // Changing only the supporters keeps the primary.
    const resupported = await request(app.getHttpServer())
      .patch(`${base}/${created.body.data.id}`)
      .set(auth)
      .send({ supporterIds: [ownerId] })
      .expect(200);
    expect(roles(resupported.body.data)).toEqual({
      [otherId]: 'PRIMARY',
      [ownerId]: 'SUPPORT',
    });

    // null clears the primary without touching supporters.
    const cleared = await request(app.getHttpServer())
      .patch(`${base}/${created.body.data.id}`)
      .set(auth)
      .send({ assigneeId: null })
      .expect(200);
    expect(roles(cleared.body.data)).toEqual({ [ownerId]: 'SUPPORT' });

    // The old array field is gone — a client still sending it must not silently succeed.
    await request(app.getHttpServer())
      .post(base)
      .set(auth)
      .send({ title: 'x', assigneeIds: [ownerId] })
      .expect(201)
      .expect((res) => expect(res.body.data.assignees).toHaveLength(0));
  });

  it('a supporter does not count toward the due-today quest, the primary does', async () => {
    const owner = await registerUser('Quest Primary');
    const org = await createOrg(owner.accessToken, 'Quest Primary Org');
    const helper = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Quest Supporter',
    );
    const ownerId = await getUserId(owner.email);
    const helperId = await getUserId(helper.email);
    const project = await createProject(owner.accessToken, org.slug, 'QPR');
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        title: 'Hôm nay',
        dueDate: new Date().toISOString(),
        assigneeId: ownerId,
        supporterIds: [helperId],
      })
      .expect(201);
    const target = async (token: string) => {
      const res = await request(app.getHttpServer())
        .get(`${API_PREFIX}/organizations/${org.slug}/gamification/quests`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      return res.body.data.find(
        (q: { questKey: string }) => q.questKey === 'DAILY_DUE_TASKS',
      ).target;
    };
    expect(await target(owner.accessToken)).toBe(1);
    expect(await target(helper.accessToken)).toBe(0);
  });
});

describe('User preferences', () => {
  it('defaults mascotCharacter to fox, and PATCH persists a new selection', async () => {
    const user = await registerUser('Preferences User');

    const before = await request(app.getHttpServer())
      .get(`${API_PREFIX}/auth/me`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(before.body.data.mascotCharacter).toBe('fox');

    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/users/me/preferences`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ mascotCharacter: 'otter' })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.mascotCharacter).toBe('otter');
      });

    const after = await request(app.getHttpServer())
      .get(`${API_PREFIX}/auth/me`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(after.body.data.mascotCharacter).toBe('otter');
  });

  it('rejects an unknown character slug', async () => {
    const user = await registerUser('Preferences User Bad');

    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/users/me/preferences`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ mascotCharacter: 'not-a-real-character' })
      .expect(400);
  });

  it('rejects a mascotCharacter another member of the same org already has, but allows it once that org member changes away from it', async () => {
    const owner = await registerUser('Character Owner');
    const org = await createOrg(owner.accessToken, 'Character Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Character Member',
    );

    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/users/me/preferences`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ mascotCharacter: 'panda' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/users/me/preferences`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ mascotCharacter: 'panda' })
      .expect(409);

    // The member sees the owner's character as taken (and not their own).
    const taken = await request(app.getHttpServer())
      .get(`${API_PREFIX}/users/me/taken-characters`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .expect(200);
    expect(taken.body.data).toContainEqual({
      character: 'panda',
      takenBy: 'Character Owner',
    });

    // A user with no shared org can freely pick the same character.
    const stranger = await registerUser('Character Stranger');
    const strangerTaken = await request(app.getHttpServer())
      .get(`${API_PREFIX}/users/me/taken-characters`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(200);
    expect(strangerTaken.body.data).toEqual([]);
    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/users/me/preferences`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .send({ mascotCharacter: 'panda' })
      .expect(200);

    // Once the owner moves off "panda", the member can now take it.
    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/users/me/preferences`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ mascotCharacter: 'owl' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/users/me/preferences`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ mascotCharacter: 'panda' })
      .expect(200);
  });
});

describe('Telegram integration', () => {
  it('consuming a valid link code via the webhook links the chat id to the user', async () => {
    const user = await registerUser('Telegram User');
    const prisma = app.get(PrismaService);
    const userRecord = await prisma.db.user.findUniqueOrThrow({
      where: { email: user.email },
    });

    const rawCode = 'integration-test-link-code';
    await prisma.db.telegramLinkCode.create({
      data: {
        userId: userRecord.id,
        codeHash: hashLinkCode(rawCode),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/integrations/telegram/webhook`)
      .set('X-Telegram-Bot-Api-Secret-Token', 'integration-test-webhook-secret')
      .send({
        update_id: 1,
        message: {
          message_id: 1,
          chat: { id: 999888777 },
          text: `/start ${rawCode}`,
        },
      })
      .expect(201);

    const updated = await prisma.db.user.findUniqueOrThrow({
      where: { id: userRecord.id },
    });
    expect(updated.telegramChatId).toBe('999888777');

    const status = await request(app.getHttpServer())
      .get(`${API_PREFIX}/integrations/telegram/status`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(status.body.data.linked).toBe(true);
  });

  it('rejects a webhook call whose secret header does not match', async () => {
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/integrations/telegram/webhook`)
      .set('X-Telegram-Bot-Api-Secret-Token', 'not-the-right-secret')
      .send({
        update_id: 2,
        message: { message_id: 2, chat: { id: 1 }, text: '/start bogus' },
      })
      .expect(401);
  });

  it('defaults digest preferences to enabled/17:00, and persists an update through GET /status', async () => {
    const user = await registerUser('Digest User');

    const initial = await request(app.getHttpServer())
      .get(`${API_PREFIX}/integrations/telegram/status`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(initial.body.data.dailyDigestEnabled).toBe(true);
    expect(initial.body.data.dailyDigestHour).toBe(17);

    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/integrations/telegram/digest-preferences`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ dailyDigestEnabled: false, dailyDigestHour: 9 })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.dailyDigestEnabled).toBe(false);
        expect(res.body.data.dailyDigestHour).toBe(9);
      });

    const after = await request(app.getHttpServer())
      .get(`${API_PREFIX}/integrations/telegram/status`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(after.body.data.dailyDigestEnabled).toBe(false);
    expect(after.body.data.dailyDigestHour).toBe(9);
  });

  it('rejects an unauthenticated digest-preferences update', async () => {
    await request(app.getHttpServer())
      .patch(`${API_PREFIX}/integrations/telegram/digest-preferences`)
      .send({ dailyDigestEnabled: true, dailyDigestHour: 8 })
      .expect(401);
  });
});

describe('Project Charter', () => {
  it('PM can save and approve a charter; a MEMBER can read but not edit it, and re-editing an approved charter reverts it to DRAFT', async () => {
    const owner = await registerUser('Charter Owner');
    const org = await createOrg(owner.accessToken, 'Charter Org');
    const project = await createProject(owner.accessToken, org.slug, 'CHR');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Charter Member',
    );

    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/charter`;

    // Nothing saved yet.
    const empty = await request(app.getHttpServer())
      .get(base)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(empty.body.data).toBeNull();

    // MEMBER cannot edit the charter (governance artifact, PM+ only).
    await request(app.getHttpServer())
      .put(base)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ purpose: 'Should be forbidden' })
      .expect(403);

    // Owner (counts as PM+) saves it.
    const saved = await request(app.getHttpServer())
      .put(base)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ purpose: 'Ra mắt sản phẩm mới', sponsorName: 'CEO' })
      .expect(200);
    expect(saved.body.data.purpose).toBe('Ra mắt sản phẩm mới');
    expect(saved.body.data.status).toBe('DRAFT');

    // MEMBER can still read it.
    const memberRead = await request(app.getHttpServer())
      .get(base)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .expect(200);
    expect(memberRead.body.data.sponsorName).toBe('CEO');

    // Approve it.
    const approved = await request(app.getHttpServer())
      .post(`${base}/approve`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    expect(approved.body.data.status).toBe('APPROVED');
    expect(approved.body.data.approvedBy.fullName).toBe('Charter Owner');

    // Editing it again reverts status to DRAFT.
    const editedAfterApproval = await request(app.getHttpServer())
      .put(base)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ purpose: 'Phạm vi đã thay đổi' })
      .expect(200);
    expect(editedAfterApproval.body.data.status).toBe('DRAFT');
    expect(editedAfterApproval.body.data.approvedById).toBeNull();
  });
});

describe('Stakeholder Register', () => {
  it('PM can add stakeholders, a MEMBER cannot, and everyone can read the list', async () => {
    const owner = await registerUser('Stakeholder Owner');
    const org = await createOrg(owner.accessToken, 'Stakeholder Org');
    const project = await createProject(owner.accessToken, org.slug, 'STK');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Stakeholder Member',
    );

    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/stakeholders`;

    await request(app.getHttpServer())
      .post(base)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ fullName: 'Khách hàng ngoài' })
      .expect(403);

    const created = await request(app.getHttpServer())
      .post(base)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        fullName: 'Khách hàng chiến lược',
        organizationName: 'Công ty ABC',
        influence: 'HIGH',
        interest: 'HIGH',
      })
      .expect(201);
    expect(created.body.data.influence).toBe('HIGH');

    const list = await request(app.getHttpServer())
      .get(base)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].fullName).toBe('Khách hàng chiến lược');
  });
});

describe('Document Registry', () => {
  it('a MEMBER can log a document, a VIEWER cannot', async () => {
    const owner = await registerUser('Document Owner');
    const org = await createOrg(owner.accessToken, 'Document Org');
    const project = await createProject(owner.accessToken, org.slug, 'DOC');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Document Member',
    );
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Document Viewer',
    );

    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/documents`;

    await request(app.getHttpServer())
      .post(base)
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ title: 'Should be forbidden', url: 'https://example.com/x.pdf' })
      .expect(403);

    const created = await request(app.getHttpServer())
      .post(base)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({
        title: 'Biên bản họp kickoff',
        url: 'https://example.com/kickoff.pdf',
        category: 'MEETING_NOTES',
      })
      .expect(201);
    expect(created.body.data.category).toBe('MEETING_NOTES');

    const list = await request(app.getHttpServer())
      .get(base)
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
  });
});

describe('Organization invite management', () => {
  it('rejects inviting an email that is already a member', async () => {
    const owner = await registerUser('Invite Conflict Owner');
    const org = await createOrg(owner.accessToken, 'Invite Conflict Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Invite Conflict Member',
    );

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: member.email, role: 'ADMIN' })
      .expect(409);
  });

  it('re-inviting the same pending email replaces the old invite instead of stacking duplicates', async () => {
    const owner = await registerUser('Invite Replace Owner');
    const org = await createOrg(owner.accessToken, 'Invite Replace Org');
    const inviteeEmail = `${uniqueSuffix()}@example.com`;

    const first = await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: inviteeEmail, role: 'MEMBER' })
      .expect(201);

    const second = await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: inviteeEmail, role: 'ADMIN' })
      .expect(201);

    const pending = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const matching = pending.body.data.filter(
      (inv: { email: string }) => inv.email === inviteeEmail,
    );
    expect(matching).toHaveLength(1);
    expect(matching[0].role).toBe('ADMIN');

    // Register the invitee under the EXACT invited email (registerUser()
    // always picks a random one) so acceptance's email-match check passes.
    const inviteeReg = await request(app.getHttpServer())
      .post(`${API_PREFIX}/auth/register`)
      .send({
        email: inviteeEmail,
        password: 'Password123',
        fullName: 'Invite Replace Invitee',
      })
      .expect(201);
    const invitee = { accessToken: inviteeReg.body.data.accessToken };

    // The first (superseded) token must no longer work.
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/invites/accept`)
      .set('Authorization', `Bearer ${invitee.accessToken}`)
      .send({ token: first.body.data.rawToken })
      .expect(404);

    // The second (current) token still works.
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/invites/accept`)
      .set('Authorization', `Bearer ${invitee.accessToken}`)
      .send({ token: second.body.data.rawToken })
      .expect(200);
  });

  it('lets an OWNER/ADMIN cancel a pending invite, after which its token no longer works', async () => {
    const owner = await registerUser('Invite Cancel Owner');
    const org = await createOrg(owner.accessToken, 'Invite Cancel Org');
    const inviteeEmail = `${uniqueSuffix()}@example.com`;

    const invite = await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: inviteeEmail, role: 'MEMBER' })
      .expect(201);

    await request(app.getHttpServer())
      .delete(
        `${API_PREFIX}/organizations/${org.slug}/invites/${invite.body.data.id}`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const pending = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(
      pending.body.data.find(
        (inv: { email: string }) => inv.email === inviteeEmail,
      ),
    ).toBeUndefined();

    const invitee = await registerUser('Invite Cancel Invitee');
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/invites/accept`)
      .set('Authorization', `Bearer ${invitee.accessToken}`)
      .send({ token: invite.body.data.rawToken })
      .expect(404);
  });

  it('a plain MEMBER cannot cancel a pending invite', async () => {
    const owner = await registerUser('Invite Cancel RBAC Owner');
    const org = await createOrg(owner.accessToken, 'Invite Cancel RBAC Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Invite Cancel RBAC Member',
    );
    const invite = await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: `${uniqueSuffix()}@example.com`, role: 'MEMBER' })
      .expect(201);

    await request(app.getHttpServer())
      .delete(
        `${API_PREFIX}/organizations/${org.slug}/invites/${invite.body.data.id}`,
      )
      .set('Authorization', `Bearer ${member.accessToken}`)
      .expect(403);
  });
});

describe('Organization archive', () => {
  it('hides an archived org from the list, blocks new projects/invites, unarchive restores it', async () => {
    const owner = await registerUser('Archive Owner');
    const org = await createOrg(owner.accessToken, 'Archive Org');

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const list = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(
      list.body.data.find((o: { slug: string }) => o.slug === org.slug),
    ).toBeUndefined();

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'ARCH', name: 'Should be blocked' })
      .expect(403);

    const member = await registerUser('Archive Invitee');
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: member.email, role: 'MEMBER' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/unarchive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const listAfter = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(
      listAfter.body.data.find((o: { slug: string }) => o.slug === org.slug),
    ).toBeDefined();

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ key: 'ARCH', name: 'Now allowed' })
      .expect(201);
  });

  it('still allows shrinkage (member removal) while archived', async () => {
    const owner = await registerUser('Archive Shrink Owner');
    const org = await createOrg(owner.accessToken, 'Archive Shrink Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Archive Shrink Member',
    );
    const membersList = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const membershipId = membersList.body.data.find(
      (m: { user: { email: string } }) => m.user.email === member.email,
    ).id;

    await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/archive`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .delete(`${API_PREFIX}/organizations/${org.slug}/members/${membershipId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
  });
});

describe('Project-level RBAC overrides', () => {
  it('grants a project-scoped override upward: an org VIEWER made PM on one project can act there but not on another', async () => {
    const owner = await registerUser('Override Owner');
    const org = await createOrg(owner.accessToken, 'Override Org');
    const projectA = await createProject(owner.accessToken, org.slug, 'OVA');
    const projectB = await createProject(owner.accessToken, org.slug, 'OVB');
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Override Viewer',
    );

    // Baseline: a VIEWER cannot create tasks anywhere.
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${projectA.key}/tasks`,
      )
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ title: 'Should be forbidden' })
      .expect(403);

    // Grant a PM override on project A only.
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${projectA.key}/members`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: await getUserId(viewer.email), role: 'PM' })
      .expect(201);

    // Now allowed on project A...
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${projectA.key}/tasks`,
      )
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ title: 'Now allowed on A' })
      .expect(201);

    // ...but still forbidden on project B in the same org (proves per-project scope, not a global unlock).
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${projectB.key}/tasks`,
      )
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ title: 'Still forbidden on B' })
      .expect(403);
  });

  it('grants a project-scoped override downward: an org PM demoted to VIEWER on one project is blocked there but not elsewhere', async () => {
    const owner = await registerUser('Downgrade Owner');
    const org = await createOrg(owner.accessToken, 'Downgrade Org');
    const projectA = await createProject(owner.accessToken, org.slug, 'DGA');
    const projectB = await createProject(owner.accessToken, org.slug, 'DGB');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Downgrade PM',
    );

    // Baseline: org PM can create tasks anywhere.
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${projectB.key}/tasks`,
      )
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ title: 'Allowed on B by default' })
      .expect(201);

    // Downgrade to VIEWER on project A only.
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${projectA.key}/members`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: await getUserId(pm.email), role: 'VIEWER' })
      .expect(201);

    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${projectA.key}/tasks`,
      )
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ title: 'Now forbidden on A' })
      .expect(403);

    // Still allowed on project B, unaffected.
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${projectB.key}/tasks`,
      )
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ title: 'Still allowed on B' })
      .expect(201);
  });

  it('re-inviting a removed member at a lower role does not resurrect their old project override', async () => {
    const owner = await registerUser('Resurrect Owner');
    const org = await createOrg(owner.accessToken, 'Resurrect Org');
    const project = await createProject(owner.accessToken, org.slug, 'RES');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Resurrect PM',
    );
    const userId = await getUserId(pm.email);

    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/members`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId, role: 'OWNER' })
      .expect(201);

    const membersList = await request(app.getHttpServer())
      .get(`${API_PREFIX}/organizations/${org.slug}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const membershipId = membersList.body.data.find(
      (m: { user: { email: string } }) => m.user.email === pm.email,
    ).id;
    await request(app.getHttpServer())
      .delete(`${API_PREFIX}/organizations/${org.slug}/members/${membershipId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    // Re-invite the SAME email at VIEWER — the old project OWNER override
    // must not silently reactivate. (inviteAndAccept always registers a
    // brand-new random user, so it can't be reused for "the same person".)
    const reinvite = await request(app.getHttpServer())
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: pm.email, role: 'VIEWER' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`${API_PREFIX}/invites/accept`)
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ token: reinvite.body.data.rawToken })
      .expect(200);

    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`,
      )
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ title: 'Should still be forbidden as VIEWER' })
      .expect(403);

    const overrides = await request(app.getHttpServer())
      .get(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/members`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    // The project creator's own auto-created OWNER override is unrelated and
    // still expected; only the removed-and-rejoined user's override must be gone.
    expect(
      overrides.body.data.find((m: { userId: string }) => m.userId === userId),
    ).toBeUndefined();
  });
});

describe('Project member management authorization', () => {
  it("a delegated project-level OWNER (plain org MEMBER) can manage that project's members; a plain org PM with no override cannot", async () => {
    const owner = await registerUser('Delegate Owner');
    const org = await createOrg(owner.accessToken, 'Delegate Org');
    const project = await createProject(owner.accessToken, org.slug, 'DEL');
    const delegate = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Delegate Member',
    );
    const outsider = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Delegate Outsider PM',
    );

    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/members`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ userId: await getUserId(delegate.email), role: 'OWNER' })
      .expect(201);

    // The plain org PM (no override on this project) cannot manage its membership.
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/members`,
      )
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({ userId: await getUserId(owner.email), role: 'MEMBER' })
      .expect(403);

    // The delegated project-level OWNER (plain org MEMBER) can.
    await request(app.getHttpServer())
      .post(
        `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/members`,
      )
      .set('Authorization', `Bearer ${delegate.accessToken}`)
      .send({ userId: await getUserId(outsider.email), role: 'VIEWER' })
      .expect(201);
  });
});

describe('Artifacts', () => {
  it('list omits htmlContent, single-get includes it, a VIEWER can read but not create', async () => {
    const owner = await registerUser('Artifact Owner');
    const org = await createOrg(owner.accessToken, 'Artifact Org');
    const project = await createProject(owner.accessToken, org.slug, 'ART');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Artifact Member',
    );
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Artifact Viewer',
    );

    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/artifacts`;

    await request(app.getHttpServer())
      .post(base)
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ title: 'Should be forbidden', htmlContent: '<h1>x</h1>' })
      .expect(403);

    const created = await request(app.getHttpServer())
      .post(base)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({
        title: 'Sơ đồ tiến độ',
        htmlContent: '<h1 id="hello">Xin chào</h1>',
      })
      .expect(201);
    expect(created.body.data.htmlContent).toBe('<h1 id="hello">Xin chào</h1>');

    const list = await request(app.getHttpServer())
      .get(base)
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].title).toBe('Sơ đồ tiến độ');
    expect(list.body.data[0]).not.toHaveProperty('htmlContent');

    const detail = await request(app.getHttpServer())
      .get(`${base}/${created.body.data.id}`)
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .expect(200);
    expect(detail.body.data.htmlContent).toBe('<h1 id="hello">Xin chào</h1>');
  });
});

describe('Sprints', () => {
  it('runs the sprint lifecycle: gate, sizing, one active sprint, snapshot on start/close, carry-over, roles', async () => {
    const owner = await registerUser('Sprint Owner');
    const org = await createOrg(owner.accessToken, 'Sprint Org');
    const project = await createProject(owner.accessToken, org.slug, 'SPR');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Sprint Member',
    );
    const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
    const p = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const dates = {
      startDate: '2026-10-01T00:00:00.000Z',
      endDate: '2026-10-14T00:00:00.000Z',
    };

    // Off by default: creating a sprint is refused until the project opts in.
    await request(app.getHttpServer())
      .post(`${p}/sprints`)
      .set(auth(owner.accessToken))
      .send({ name: 'S1', ...dates })
      .expect(409);
    await request(app.getHttpServer())
      .patch(p)
      .set(auth(owner.accessToken))
      .send({ sprintsEnabled: true })
      .expect(200);

    // Only managers plan sprints.
    await request(app.getHttpServer())
      .post(`${p}/sprints`)
      .set(auth(member.accessToken))
      .send({ name: 'Nope', ...dates })
      .expect(403);
    await request(app.getHttpServer())
      .post(`${p}/sprints`)
      .set(auth(owner.accessToken))
      .send({
        name: 'Bad',
        startDate: '2026-10-14T00:00:00.000Z',
        endDate: '2026-10-01T00:00:00.000Z',
      })
      .expect(400);

    const s1 = (
      await request(app.getHttpServer())
        .post(`${p}/sprints`)
        .set(auth(owner.accessToken))
        .send({ name: 'S1', goal: 'Ship it', ...dates })
        .expect(201)
    ).body.data;
    const s2 = (
      await request(app.getHttpServer())
        .post(`${p}/sprints`)
        .set(auth(owner.accessToken))
        .send({
          name: 'S2',
          startDate: '2026-10-15T00:00:00.000Z',
          endDate: '2026-10-28T00:00:00.000Z',
        })
        .expect(201)
    ).body.data;
    expect(s1.status).toBe('PLANNED');

    const mk = async (
      title: string,
      storyPoints: number | null,
      sprintId: string | null,
    ) =>
      (
        await request(app.getHttpServer())
          .post(`${p}/tasks`)
          .set(auth(member.accessToken))
          .send({
            title,
            ...(storyPoints ? { storyPoints } : {}),
            ...(sprintId ? { sprintId } : {}),
          })
          .expect(201)
      ).body.data;
    const a = await mk('A', 5, s1.id);
    const b = await mk('B', 3, s1.id);
    await mk('Backlog item', 8, null);

    const list = (
      await request(app.getHttpServer())
        .get(`${p}/sprints`)
        .set(auth(member.accessToken))
        .expect(200)
    ).body.data;
    expect(list.find((s: { id: string }) => s.id === s1.id)).toMatchObject({
      plannedLoad: 8,
      taskCount: 2,
      doneLoad: 0,
    });

    // Start snapshots the commitment; a second active sprint is refused.
    const started = (
      await request(app.getHttpServer())
        .post(`${p}/sprints/${s1.id}/start`)
        .set(auth(owner.accessToken))
        .expect(200)
    ).body.data;
    expect(started).toMatchObject({ status: 'ACTIVE', committedLoad: 8 });
    await request(app.getHttpServer())
      .post(`${p}/sprints/${s2.id}/start`)
      .set(auth(owner.accessToken))
      .expect(409);
    await request(app.getHttpServer())
      .delete(`${p}/sprints/${s1.id}`)
      .set(auth(owner.accessToken))
      .expect(409);

    // Finish A, then close carrying B over to S2.
    await request(app.getHttpServer())
      .patch(`${p}/tasks/${a.id}`)
      .set(auth(member.accessToken))
      .send({ status: 'DONE' })
      .expect(200);
    const closed = (
      await request(app.getHttpServer())
        .post(`${p}/sprints/${s1.id}/close`)
        .set(auth(owner.accessToken))
        .send({ moveUnfinishedTo: s2.id })
        .expect(200)
    ).body.data;
    expect(closed).toMatchObject({
      status: 'CLOSED',
      committedLoad: 8,
      completedLoad: 5,
    });
    const moved = (
      await request(app.getHttpServer())
        .get(`${p}/tasks/${b.id}`)
        .set(auth(member.accessToken))
        .expect(200)
    ).body.data;
    expect(moved.sprintId).toBe(s2.id);

    // A closed sprint takes no more work and cannot be edited.
    await request(app.getHttpServer())
      .post(`${p}/tasks`)
      .set(auth(member.accessToken))
      .send({ title: 'Late', sprintId: s1.id })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`${p}/sprints/${s1.id}`)
      .set(auth(owner.accessToken))
      .send({ name: 'x' })
      .expect(409);

    // Deleting a planned sprint returns its tasks to the backlog.
    await request(app.getHttpServer())
      .delete(`${p}/sprints/${s2.id}`)
      .set(auth(owner.accessToken))
      .expect(204);
    const back = (
      await request(app.getHttpServer())
        .get(`${p}/tasks/${b.id}`)
        .set(auth(member.accessToken))
        .expect(200)
    ).body.data;
    expect(back.sprintId).toBeNull();
  });

  it('does not let a sprint of one project or org be addressed through another', async () => {
    const owner = await registerUser('Sprint Iso');
    const org = await createOrg(owner.accessToken, 'Sprint Iso Org');
    const one = await createProject(owner.accessToken, org.slug, 'ONE');
    const two = await createProject(owner.accessToken, org.slug, 'TWO');
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const base = (k: string) =>
      `${API_PREFIX}/organizations/${org.slug}/projects/${k}`;
    for (const k of [one.key, two.key])
      await request(app.getHttpServer())
        .patch(base(k))
        .set(auth)
        .send({ sprintsEnabled: true })
        .expect(200);
    const s = (
      await request(app.getHttpServer())
        .post(`${base(one.key)}/sprints`)
        .set(auth)
        .send({
          name: 'S',
          startDate: '2026-10-01T00:00:00.000Z',
          endDate: '2026-10-02T00:00:00.000Z',
        })
        .expect(201)
    ).body.data;

    await request(app.getHttpServer())
      .post(`${base(two.key)}/sprints/${s.id}/start`)
      .set(auth)
      .expect(404);
    await request(app.getHttpServer())
      .post(`${base(two.key)}/tasks`)
      .set(auth)
      .send({ title: 'x', sprintId: s.id })
      .expect(400);
  });
});

describe('AI routes stay inside the URL project', () => {
  it("refuses a task of project B addressed through project A's URL, before any quota is spent", async () => {
    const owner = await registerUser('AI Scope Owner');
    const org = await createOrg(owner.accessToken, 'AI Scope Org');
    const a = await createProject(owner.accessToken, org.slug, 'AIA');
    const b = await createProject(owner.accessToken, org.slug, 'AIB');
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const task = (
      await request(app.getHttpServer())
        .post(`${API_PREFIX}/organizations/${org.slug}/projects/${b.key}/tasks`)
        .set(auth)
        .send({ title: 'Secret of B' })
        .expect(201)
    ).body.data;

    for (const route of ['summarize', 'suggest-subtasks']) {
      // Repeat past the daily cap (3): every call must be a 404, never a 429.
      for (let i = 0; i < 4; i++) {
        await request(app.getHttpServer())
          .post(
            `${API_PREFIX}/organizations/${org.slug}/projects/${a.key}/tasks/${task.id}/${route}`,
          )
          .set(auth)
          .expect(404);
      }
    }
  });
});

describe('Private projects', () => {
  it('hides a private project from everyone but owners/admins and its members, on every read path', async () => {
    const owner = await registerUser('Priv Owner');
    const org = await createOrg(owner.accessToken, 'Priv Org');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Priv PM',
    );
    const customer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Priv Customer',
    );
    const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
    const http = () => request(app.getHttpServer());
    const org$ = `${API_PREFIX}/organizations/${org.slug}`;

    await createProject(owner.accessToken, org.slug, 'PUB');
    const priv = (
      await http()
        .post(`${org$}/projects`)
        .set(auth(owner.accessToken))
        .send({ key: 'SEC', name: 'Secret client', isPrivate: true })
        .expect(201)
    ).body.data;
    expect(priv.isPrivate).toBe(true);
    const sec = `${org$}/projects/SEC`;
    const task = (
      await http()
        .post(`${sec}/tasks`)
        .set(auth(owner.accessToken))
        .send({
          title: 'Confidential work',
          dueDate: '2020-01-01T00:00:00.000Z',
        })
        .expect(201)
    ).body.data;
    // Assign the PM so we can prove even their own assignment stays hidden.
    const pmId = await getUserId(pm.email);
    await http()
      .post(`${sec}/tasks/${task.id}/assignees`)
      .set(auth(owner.accessToken))
      .send({ userId: pmId, role: 'PRIMARY' });

    const keys = async (t: string) =>
      (
        await http().get(`${org$}/projects`).set(auth(t)).expect(200)
      ).body.data.map((p: { key: string }) => p.key);

    // Owner sees both; the PM and the customer see only the public one.
    expect(await keys(owner.accessToken)).toEqual(
      expect.arrayContaining(['PUB', 'SEC']),
    );
    for (const who of [pm, customer]) {
      expect(await keys(who.accessToken)).toEqual(['PUB']);
      await http().get(sec).set(auth(who.accessToken)).expect(404);
      await http().get(`${sec}/tasks`).set(auth(who.accessToken)).expect(404);
      await http()
        .get(`${sec}/dashboard`)
        .set(auth(who.accessToken))
        .expect(404);
    }

    const myTasks = await http()
      .get(`${org$}/my-tasks`)
      .set(auth(pm.accessToken))
      .expect(200);
    expect(JSON.stringify(myTasks.body)).not.toContain('Confidential');

    const dash = async (t: string) =>
      (await http().get(`${org$}/dashboard`).set(auth(t)).expect(200)).body
        .data;
    expect((await dash(owner.accessToken)).totalProjects).toBe(2);
    expect((await dash(pm.accessToken)).totalProjects).toBe(1);
    expect(JSON.stringify(await dash(pm.accessToken))).not.toContain(
      'Confidential',
    );
    expect(JSON.stringify(await dash(owner.accessToken))).toContain(
      'Confidential',
    );

    const feed = async (t: string) =>
      JSON.stringify(
        (await http().get(`${org$}/activity`).set(auth(t)).expect(200)).body,
      );
    // The activity row is written just after the response, so wait for it on the owner's feed.
    for (
      let i = 0;
      i < 20 && !(await feed(owner.accessToken)).includes('Confidential');
      i++
    )
      await new Promise((r) => setTimeout(r, 100));
    expect(await feed(owner.accessToken)).toContain('Confidential');
    expect(await feed(pm.accessToken)).not.toContain('Confidential');
    expect(await feed(pm.accessToken)).not.toContain('Secret client');

    // Adding the customer as a project member (read-only) opens exactly this project to them.
    await http()
      .post(`${sec}/members`)
      .set(auth(owner.accessToken))
      .send({ userId: await getUserId(customer.email), role: 'VIEWER' })
      .expect(201);
    expect(await keys(customer.accessToken)).toEqual(
      expect.arrayContaining(['PUB', 'SEC']),
    );
    await http()
      .get(`${sec}/tasks`)
      .set(auth(customer.accessToken))
      .expect(200);
    await http()
      .post(`${sec}/tasks`)
      .set(auth(customer.accessToken))
      .send({ title: 'nope' })
      .expect(403);
  });

  it('a PM who makes a project private keeps access to it', async () => {
    const owner = await registerUser('Priv2 Owner');
    const org = await createOrg(owner.accessToken, 'Priv2 Org');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Priv2 PM',
    );
    const base = `${API_PREFIX}/organizations/${org.slug}/projects`;
    await createProject(owner.accessToken, org.slug, 'OPEN');
    // The owner created it, so the PM has no membership yet — a PM-level update is still allowed on an open project.
    await request(app.getHttpServer())
      .patch(`${base}/OPEN`)
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ isPrivate: true })
      .expect(200);
    await request(app.getHttpServer())
      .get(`${base}/OPEN`)
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .expect(200);
  });
});

describe('Daily reports', () => {
  const http = () => request(app.getHttpServer());
  const setup = async (label: string) => {
    const owner = await registerUser(`${label} Owner`);
    const org = await createOrg(owner.accessToken, `${label} Org`);
    const project = await createProject(owner.accessToken, org.slug, 'DRP');
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    return { owner, org, project, auth, base };
  };
  const dbOf = () => app.get(PrismaService).db;
  const today = () => vnDateKey();

  it('measures today live, counts work completed today, and un-counts it when reopened', async () => {
    const { auth, base } = await setup('Live');
    const mk = async (title: string) =>
      (await http().post(`${base}/tasks`).set(auth).send({ title }).expect(201))
        .body.data;
    const a = await mk('A');
    await mk('B');
    await http()
      .patch(`${base}/tasks/${a.id}`)
      .set(auth)
      .send({ status: 'DONE' })
      .expect(200);

    let r = (await http().get(`${base}/reports/daily`).set(auth).expect(200))
      .body.data;
    expect(r).toMatchObject({
      date: today(),
      isLive: true,
      previous: null,
      deltas: {},
    });
    expect(r.current).toMatchObject({
      tasksTotal: 2,
      done: 1,
      todo: 1,
      completedCount: 1,
      createdCount: 2,
      progressPct: 50,
    });
    expect(
      r.highlights.completed.map((t: { title: string }) => t.title),
    ).toEqual(['A']);

    await http()
      .patch(`${base}/tasks/${a.id}`)
      .set(auth)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    r = (await http().get(`${base}/reports/daily`).set(auth).expect(200)).body
      .data;
    expect(r.current).toMatchObject({
      done: 0,
      inProgress: 1,
      completedCount: 0,
    });
    expect(r.highlights.completed).toEqual([]);
  });

  it('compares with the previous day (or any earlier day) and returns the trend', async () => {
    const { project, auth, base, org } = await setup('Compare');
    const t = today();
    const row = (date: string, over: Record<string, number>) => ({
      organizationId: org.id,
      projectId: project.id,
      date: new Date(`${date}T00:00:00Z`),
      generatedAt: new Date(),
      tasksTotal: 10,
      todo: 5,
      inProgress: 2,
      inReview: 0,
      done: 3,
      blocked: 0,
      overdue: 1,
      progressPct: 30,
      createdCount: 0,
      completedCount: 0,
      openRisks: 2,
      openIssues: 0,
      deliverablesTotal: 0,
      deliverablesAccepted: 0,
      milestonesTotal: 0,
      milestonesDone: 0,
      activityCount: 0,
      activeUsers: 0,
      ...over,
    });
    await dbOf().projectDailySnapshot.createMany({
      data: [
        row(addDaysKey(t, -1), {}),
        row(addDaysKey(t, -7), { done: 1, overdue: 4, progressPct: 10 }),
      ],
    });
    for (const title of ['x', 'y'])
      await http().post(`${base}/tasks`).set(auth).send({ title }).expect(201);

    const r = (await http().get(`${base}/reports/daily`).set(auth).expect(200))
      .body.data;
    expect(r.comparedTo).toBe(addDaysKey(t, -1));
    expect(r.previous.done).toBe(3);
    expect(r.deltas.tasksTotal).toBe(-8); // 2 live tasks vs 10 yesterday
    expect(r.deltas.done).toBe(-3);
    expect(r.trend.map((s: { date: string }) => s.date)).toEqual([
      addDaysKey(t, -7),
      addDaysKey(t, -1),
      t,
    ]);

    const week = (
      await http()
        .get(`${base}/reports/daily?compareTo=${addDaysKey(t, -7)}`)
        .set(auth)
        .expect(200)
    ).body.data;
    expect(week.previous.overdue).toBe(4);

    // A day nobody snapshotted has no data, not made-up data.
    const gap = (
      await http()
        .get(`${base}/reports/daily?date=${addDaysKey(t, -3)}`)
        .set(auth)
        .expect(200)
    ).body.data;
    expect(gap).toMatchObject({ isLive: false, current: null, deltas: {} });
    const stored = (
      await http()
        .get(`${base}/reports/daily?date=${addDaysKey(t, -1)}`)
        .set(auth)
        .expect(200)
    ).body.data;
    expect(stored).toMatchObject({ isLive: false });
    expect(stored.current.done).toBe(3);
  });

  it('rejects impossible dates', async () => {
    const { auth, base } = await setup('Dates');
    const get = (q: string) =>
      http().get(`${base}/reports/daily?${q}`).set(auth);
    await get(`date=${addDaysKey(today(), 1)}`).expect(400);
    await get('date=2026-02-30').expect(400);
    await get('date=nope').expect(400);
    await get(
      `date=${addDaysKey(today(), -2)}&compareTo=${addDaysKey(today(), -2)}`,
    ).expect(400);
    await get(
      `date=${addDaysKey(today(), -2)}&compareTo=${addDaysKey(today(), -1)}`,
    ).expect(400);
  });

  it('hides a private project from people who cannot see it', async () => {
    const { owner, org } = await setup('Private');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Report PM',
    );
    const sec = `${API_PREFIX}/organizations/${org.slug}/projects/SEC`;
    await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set({ Authorization: `Bearer ${owner.accessToken}` })
      .send({ key: 'SEC', name: 'Secret', isPrivate: true })
      .expect(201);
    await http()
      .get(`${sec}/reports/daily`)
      .set({ Authorization: `Bearer ${pm.accessToken}` })
      .expect(404);
    await http()
      .get(`${sec}/reports/daily`)
      .set({ Authorization: `Bearer ${owner.accessToken}` })
      .expect(200);
  });

  it('fixes a snapshot for every live project at night, and tells managers once in the morning', async () => {
    const { owner, org, project, auth, base } = await setup('Night');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Night PM',
    );
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Night Member',
    );
    const svc = app.get(ReportsService);
    await http()
      .post(`${base}/tasks`)
      .set(auth)
      .send({ title: 'Late', dueDate: '2020-01-01T00:00:00.000Z' })
      .expect(201);

    expect(await svc.snapshotAll()).toBeGreaterThan(0);
    const snap = await dbOf().projectDailySnapshot.findUniqueOrThrow({
      where: {
        projectId_date: {
          projectId: project.id,
          date: new Date(`${today()}T00:00:00Z`),
        },
      },
    });
    expect(snap).toMatchObject({ tasksTotal: 1, overdue: 1 });

    // Pretend that snapshot was yesterday's: the morning job reports days that have ended.
    await dbOf().projectDailySnapshot.update({
      where: { id: snap.id },
      data: {
        date: new Date(`${addDaysKey(today(), -1)}T00:00:00Z`),
        activityCount: 4,
      },
    });
    await svc.notifyPending();
    const inbox = async (t: string) =>
      (
        await http()
          .get(`${API_PREFIX}/organizations/${org.slug}/notifications`)
          .set({ Authorization: `Bearer ${t}` })
          .expect(200)
      ).body.data.items.filter(
        (n: { type: string; projectKey: string }) =>
          n.type === 'DAILY_REPORT' && n.projectKey === project.key,
      );
    const ownerMail = await inbox(owner.accessToken);
    expect(ownerMail).toHaveLength(1);
    expect(ownerMail[0]).toMatchObject({
      entityKind: 'report',
      entityId: addDaysKey(today(), -1),
    });
    expect(JSON.parse(ownerMail[0].detail)).toMatchObject({ overdue: 1 });
    expect(await inbox(pm.accessToken)).toHaveLength(1);
    expect(await inbox(member.accessToken)).toHaveLength(0);

    // Running it again (or after a restart) must not repeat itself.
    await svc.notifyPending();
    expect(await inbox(owner.accessToken)).toHaveLength(1);
  });
});

describe('Task list payload', () => {
  it('is lean (no description) yet complete: assignees, subtask counts, order, and the detail still has the description', async () => {
    const owner = await registerUser('List Owner');
    const org = await createOrg(owner.accessToken, 'List Org');
    const project = await createProject(owner.accessToken, org.slug, 'LST');
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}/tasks`;
    const me = (
      await request(app.getHttpServer())
        .get(`${API_PREFIX}/auth/me`)
        .set(auth)
        .expect(200)
    ).body.data;
    const parent = (
      await request(app.getHttpServer())
        .post(base)
        .set(auth)
        .send({
          title: 'Parent',
          description: 'Long **rich** description',
          assigneeId: me.id,
        })
        .expect(201)
    ).body.data;
    for (const title of ['Child 1', 'Child 2']) {
      await request(app.getHttpServer())
        .post(base)
        .set(auth)
        .send({ title, parentTaskId: parent.id })
        .expect(201);
    }

    const list = (
      await request(app.getHttpServer()).get(base).set(auth).expect(200)
    ).body.data;
    expect(list.map((t: { title: string }) => t.title)).toEqual([
      'Parent',
      'Child 1',
      'Child 2',
    ]);
    const p = list.find((t: { id: string }) => t.id === parent.id);
    expect(p.description).toBeNull();
    expect(p.subtaskCount).toBe(2);
    expect(p.assignees).toHaveLength(1);
    expect(p.assignees[0]).toMatchObject({
      id: me.id,
      role: 'PRIMARY',
      fullName: me.fullName,
    });
    expect(
      list.find((t: { title: string }) => t.title === 'Child 1').subtaskCount,
    ).toBe(0);

    // Filtering by parent keeps counts and assignees right too.
    const kids = (
      await request(app.getHttpServer())
        .get(`${base}?parentTaskId=${parent.id}`)
        .set(auth)
        .expect(200)
    ).body.data;
    expect(kids).toHaveLength(2);

    // The task page still gets the description.
    const detail = (
      await request(app.getHttpServer())
        .get(`${base}/${parent.id}`)
        .set(auth)
        .expect(200)
    ).body.data;
    expect(detail.description).toBe('Long **rich** description');
  });
});

describe('Sprint burndown', () => {
  const http = () => request(app.getHttpServer());
  const iso = (key: string) => `${key}T00:00:00.000Z`;

  it('records the commitment on start, follows progress and scope changes, and keeps the outcome after closing', async () => {
    const owner = await registerUser('Burn Owner');
    const org = await createOrg(owner.accessToken, 'Burn Org');
    const project = await createProject(owner.accessToken, org.slug, 'BRN');
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Burn Viewer',
    );
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const p = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const today = vnDateKey();
    await http().patch(p).set(auth).send({ sprintsEnabled: true }).expect(200);
    const sprint = (
      await http()
        .post(`${p}/sprints`)
        .set(auth)
        .send({
          name: 'S1',
          startDate: iso(today),
          endDate: iso(addDaysKey(today, 4)),
        })
        .expect(201)
    ).body.data;
    const later = (
      await http()
        .post(`${p}/sprints`)
        .set(auth)
        .send({
          name: 'S2',
          startDate: iso(addDaysKey(today, 5)),
          endDate: iso(addDaysKey(today, 9)),
        })
        .expect(201)
    ).body.data;
    const mk = async (title: string, sprintId: string | null = sprint.id) =>
      (
        await http()
          .post(`${p}/tasks`)
          .set(auth)
          .send({ title, storyPoints: 5, ...(sprintId ? { sprintId } : {}) })
          .expect(201)
      ).body.data;
    const a = await mk('A');
    await mk('B');
    await mk('C');
    const get = async (id: string, headers = auth) =>
      (await http().get(`${p}/sprints/${id}/burndown`).set(headers).expect(200))
        .body.data;

    // Not started: nothing to plot.
    const planned = await get(sprint.id);
    expect(planned.pace.status).toBe('not_started');
    expect(
      planned.days.every(
        (d: { remaining: number | null }) => d.remaining === null,
      ),
    ).toBe(true);

    await http().post(`${p}/sprints/${sprint.id}/start`).set(auth).expect(200);
    let b = await get(sprint.id);
    expect(b).toMatchObject({
      committed: 15,
      planned: 15,
      done: 0,
      remaining: 15,
      scopeChange: 0,
      today,
    });
    expect(b.days).toHaveLength(5);
    expect(b.days.map((d: { ideal: number }) => d.ideal)).toEqual([
      15, 11.3, 7.5, 3.8, 0,
    ]);
    expect(b.days[0]).toMatchObject({ date: today, remaining: 15 });
    expect(b.days[1].remaining).toBeNull(); // tomorrow has not happened

    // Finish one task and add another mid-sprint: remaining 15 - 5 + 5 = 15, scope +5.
    await http()
      .patch(`${p}/tasks/${a.id}`)
      .set(auth)
      .send({ status: 'DONE' })
      .expect(200);
    await mk('D');
    b = await get(sprint.id);
    expect(b).toMatchObject({
      planned: 20,
      done: 5,
      remaining: 15,
      scopeChange: 5,
    });

    // The nightly job writes the same point (idempotent), and a viewer can read the chart.
    expect(await app.get(SprintsService).snapshotActive()).toBeGreaterThan(0);
    expect(
      (await get(sprint.id, { Authorization: `Bearer ${viewer.accessToken}` }))
        .remaining,
    ).toBe(15);

    // Close it, carrying unfinished work to S2: the burndown still shows how it ended.
    await http()
      .post(`${p}/sprints/${sprint.id}/close`)
      .set(auth)
      .send({ moveUnfinishedTo: later.id })
      .expect(200);
    const closed = await get(sprint.id);
    expect(closed.pace.status).toBe('closed');
    expect(closed).toMatchObject({ planned: 20, done: 5, remaining: 15 });
    expect(closed.days[0].remaining).toBe(15); // ends the day it began: same-day close overwrote today's point
  });

  it('will not show another project’s sprint', async () => {
    const owner = await registerUser('Burn Iso');
    const org = await createOrg(owner.accessToken, 'Burn Iso Org');
    const one = await createProject(owner.accessToken, org.slug, 'ONE');
    const two = await createProject(owner.accessToken, org.slug, 'TWO');
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const base = (k: string) =>
      `${API_PREFIX}/organizations/${org.slug}/projects/${k}`;
    await http()
      .patch(base(one.key))
      .set(auth)
      .send({ sprintsEnabled: true })
      .expect(200);
    const s = (
      await http()
        .post(`${base(one.key)}/sprints`)
        .set(auth)
        .send({
          name: 'S',
          startDate: iso(vnDateKey()),
          endDate: iso(addDaysKey(vnDateKey(), 3)),
        })
        .expect(201)
    ).body.data;
    await http()
      .get(`${base(two.key)}/sprints/${s.id}/burndown`)
      .set(auth)
      .expect(404);
  });
});

describe('Sprint review', () => {
  const http = () => request(app.getHttpServer());
  const iso = (key: string) => `${key}T00:00:00.000Z`;

  const setup = async (label: string) => {
    const owner = await registerUser(`${label} Owner`);
    const org = await createOrg(owner.accessToken, `${label} Org`);
    const project = await createProject(owner.accessToken, org.slug, 'REV');
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const p = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    await http().patch(p).set(auth).send({ sprintsEnabled: true }).expect(200);
    const today = vnDateKey();
    const sprint = async (name: string, from: number, to: number) =>
      (
        await http()
          .post(`${p}/sprints`)
          .set(auth)
          .send({
            name,
            goal: `Goal of ${name}`,
            startDate: iso(addDaysKey(today, from)),
            endDate: iso(addDaysKey(today, to)),
          })
          .expect(201)
      ).body.data;
    const task = async (title: string, sprintId: string | null, points = 5) =>
      (
        await http()
          .post(`${p}/tasks`)
          .set(auth)
          .send({
            title,
            storyPoints: points,
            ...(sprintId ? { sprintId } : {}),
          })
          .expect(201)
      ).body.data;
    const review = async (id: string, headers = auth) =>
      (await http().get(`${p}/sprints/${id}/review`).set(headers)).body.data;
    return { owner, org, project, auth, p, sprint, task, review, today };
  };

  it('previews a running sprint, freezes the outcome at closing (what was delivered, left over and added), and keeps it after the work moves on', async () => {
    const { owner, org, auth, p, sprint, task, review } = await setup('Rev');
    const s1 = await sprint('S1', 0, 4);
    const s2 = await sprint('S2', 5, 9);
    const me = (await http().get(`${API_PREFIX}/auth/me`).set(auth).expect(200))
      .body.data;
    const a = await task('Alpha', s1.id);
    await http()
      .patch(`${p}/tasks/${a.id}`)
      .set(auth)
      .send({ assigneeId: me.id })
      .expect(200);
    await task('Beta', s1.id);
    await task('Gamma', s1.id, 3);
    await http().post(`${p}/sprints/${s1.id}/start`).set(auth).expect(200);
    await http()
      .patch(`${p}/tasks/${a.id}`)
      .set(auth)
      .send({ status: 'DONE' })
      .expect(200);
    await task('Delta (added mid-sprint)', s1.id, 2);

    const preview = await review(s1.id);
    expect(preview).toMatchObject({ isPreview: true, detailsAvailable: true });
    expect(preview.summary).toMatchObject({
      committed: 13,
      added: 2,
      finalPlanned: 15,
      completed: 5,
      unfinished: 10,
      completionPct: 33,
      doneCount: 1,
      unfinishedCount: 3,
      addedCount: 1,
    });
    expect(preview.delivered.map((i: { title: string }) => i.title)).toEqual([
      'Alpha',
    ]);
    expect(
      preview.unfinished.find((i: { title: string }) =>
        i.title.startsWith('Delta'),
      ).addedMidSprint,
    ).toBe(true);
    expect(preview.people).toEqual([
      expect.objectContaining({ id: me.id, doneLoad: 5, doneCount: 1 }),
    ]);

    await http()
      .post(`${p}/sprints/${s1.id}/close`)
      .set(auth)
      .send({ moveUnfinishedTo: s2.id })
      .expect(200);
    // The unfinished work has left the sprint...
    const tasks = (await http().get(`${p}/tasks`).set(auth).expect(200)).body
      .data;
    expect(
      tasks
        .filter((t: { sprintId: string | null }) => t.sprintId === s1.id)
        .map((t: { title: string }) => t.title),
    ).toEqual(['Alpha']);
    // ...but the review still knows what the sprint held and where each leftover went.
    const closed = await review(s1.id);
    expect(closed).toMatchObject({ isPreview: false, detailsAvailable: true });
    expect(closed.summary).toMatchObject({
      committed: 13,
      finalPlanned: 15,
      completed: 5,
      unfinishedCount: 3,
    });
    expect(closed.unfinished).toHaveLength(3);
    expect(
      closed.unfinished.every(
        (i: { carriedTo: { kind: string; name: string } }) =>
          i.carriedTo.kind === 'sprint' && i.carriedTo.name === 'S2',
      ),
    ).toBe(true);
    expect(closed.history).toEqual([
      expect.objectContaining({
        id: s1.id,
        committed: 13,
        completed: 5,
        isCurrent: true,
      }),
    ]);
    expect(closed.velocityAvg).toBeNull(); // nothing before it to compare with

    // A second sprint that closes with leftovers sent to the backlog compares with the first.
    await http().post(`${p}/sprints/${s2.id}/start`).set(auth).expect(200);
    await http()
      .post(`${p}/sprints/${s2.id}/close`)
      .set(auth)
      .send({ moveUnfinishedTo: null })
      .expect(200);
    const second = await review(s2.id);
    expect(second.velocityAvg).toBe(5);
    expect(
      second.unfinished.every(
        (i: { carriedTo: { kind: string } }) => i.carriedTo.kind === 'backlog',
      ),
    ).toBe(true);
    expect(second.history.map((h: { name: string }) => h.name)).toEqual([
      'S1',
      'S2',
    ]);
    void owner;
    void org;
  });

  it('lets managers record the goal result and notes; others can read but not write; a sprint that has not started has no review', async () => {
    const { owner, org, p, sprint, task, review, auth } = await setup('Rev2');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Rev PM',
    );
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Rev Member',
    );
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Rev Viewer',
    );
    const as = (t: string) => ({ Authorization: `Bearer ${t}` });
    const s = await sprint('S', 0, 3);
    await task('One', s.id);

    await http().get(`${p}/sprints/${s.id}/review`).set(auth).expect(409); // planned
    await http()
      .put(`${p}/sprints/${s.id}/review`)
      .set(auth)
      .send({ goalResult: 'MET' })
      .expect(409);
    await http().post(`${p}/sprints/${s.id}/start`).set(auth).expect(200);

    await http()
      .put(`${p}/sprints/${s.id}/review`)
      .set(as(member.accessToken))
      .send({ goalResult: 'MET' })
      .expect(403);
    await http()
      .put(`${p}/sprints/${s.id}/review`)
      .set(as(viewer.accessToken))
      .send({ goalResult: 'MET' })
      .expect(403);
    await http()
      .put(`${p}/sprints/${s.id}/review`)
      .set(auth)
      .send({ goalResult: 'GREAT' })
      .expect(400);
    await http()
      .put(`${p}/sprints/${s.id}/review`)
      .set(auth)
      .send({ reviewNotes: 'x'.repeat(5001) })
      .expect(400);

    const saved = (
      await http()
        .put(`${p}/sprints/${s.id}/review`)
        .set(as(pm.accessToken))
        .send({ goalResult: 'PARTIAL', reviewNotes: '  Demo went well.  ' })
        .expect(200)
    ).body.data;
    expect(saved).toMatchObject({
      goalResult: 'PARTIAL',
      reviewNotes: 'Demo went well.',
    });
    expect((await review(s.id, as(viewer.accessToken))).reviewNotes).toBe(
      'Demo went well.',
    );
    // Clearing works, and leaving a field out leaves it alone.
    await http()
      .put(`${p}/sprints/${s.id}/review`)
      .set(auth)
      .send({ goalResult: null })
      .expect(200);
    const after = await review(s.id);
    expect(after).toMatchObject({
      goalResult: null,
      reviewNotes: 'Demo went well.',
    });
  });

  it('degrades honestly for a sprint closed before reviews existed: totals only, no invented detail', async () => {
    const { auth, p, sprint, task, review, today } = await setup('Rev3');
    const s = await sprint('Old', 0, 3);
    await task('Kept', s.id);
    await http().post(`${p}/sprints/${s.id}/start`).set(auth).expect(200);
    await http()
      .post(`${p}/sprints/${s.id}/close`)
      .set(auth)
      .send({ moveUnfinishedTo: null })
      .expect(200);
    await app.get(PrismaService).db.sprint.update({
      where: { id: s.id },
      data: { outcome: Prisma.DbNull, committedLoad: 20, completedLoad: 15 },
    });
    const r = await review(s.id);
    expect(r.detailsAvailable).toBe(false);
    expect(r.summary).toMatchObject({
      committed: 20,
      finalPlanned: 20,
      completed: 15,
      unfinished: 5,
      completionPct: 75,
      addedCount: 0,
    });
    expect(r.people).toEqual([]);
    void today;
  });
});

describe('Change history', () => {
  const http = () => request(app.getHttpServer());
  const setup = async (label: string) => {
    const owner = await registerUser(`${label} Owner`);
    const org = await createOrg(owner.accessToken, `${label} Org`);
    const project = await createProject(owner.accessToken, org.slug, 'HST');
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const p = `${API_PREFIX}/organizations/${org.slug}/projects/${project.key}`;
    const history = async (query = '', headers = auth) =>
      (await http().get(`${p}/history${query}`).set(headers).expect(200)).body
        .data as {
        items: {
          action: string;
          entityType: string;
          entityId: string;
          label: string | null;
          subject: { type: string; id: string } | null;
          actor: { fullName: string } | null;
          changes:
            | { field: string; from?: unknown; to?: unknown; changed?: true }[]
            | null;
          snapshot: Record<string, unknown> | null;
        }[];
        nextCursor: string | null;
      };
    return { owner, org, project, auth, p, history };
  };

  it('records who changed what, from and to — and what a deleted item held', async () => {
    const { p, auth, history } = await setup('Risk');
    const risk = (
      await http()
        .post(`${p}/risks`)
        .set(auth)
        .send({
          type: 'RISK',
          title: 'Vendor may be late',
          probability: 3,
          impact: 4,
        })
        .expect(201)
    ).body.data;
    await http()
      .patch(`${p}/risks/${risk.id}`)
      .set(auth)
      .send({ status: 'MITIGATING', title: 'Vendor may deliver late' })
      .expect(200);
    await http().delete(`${p}/risks/${risk.id}`).set(auth).expect(200);

    const items = (await history(`?entityType=RiskIssue&entityId=${risk.id}`))
      .items;
    expect(items.map((i) => i.action)).toEqual(['DELETE', 'UPDATE', 'CREATE']); // newest first
    expect(items[2]).toMatchObject({
      entityType: 'RiskIssue',
      label: 'Vendor may be late',
      actor: { fullName: 'Risk Owner' },
    });
    expect(items[2]!.snapshot).toMatchObject({
      title: 'Vendor may be late',
      probability: 3,
      impact: 4,
    });
    const update = items[1]!;
    expect(update.label).toBe('Vendor may deliver late');
    expect(update.changes).toEqual(
      expect.arrayContaining([
        { field: 'status', from: 'IDENTIFIED', to: 'MITIGATING' },
        {
          field: 'title',
          from: 'Vendor may be late',
          to: 'Vendor may deliver late',
        },
      ]),
    );
    // Deleted, but still recognisable and recoverable from the trail.
    expect(items[0]!.snapshot).toMatchObject({
      title: 'Vendor may deliver late',
      status: 'MITIGATING',
    });
    expect(items[0]!.label).toBe('Vendor may deliver late');
  });

  it('keeps task edits (without leaking description text) and files assignee changes under the task', async () => {
    const { p, auth, owner, history } = await setup('Task');
    const me = (await http().get(`${API_PREFIX}/auth/me`).set(auth).expect(200))
      .body.data;
    void owner;
    const task = (
      await http()
        .post(`${p}/tasks`)
        .set(auth)
        .send({ title: 'Write spec' })
        .expect(201)
    ).body.data;
    await http()
      .patch(`${p}/tasks/${task.id}`)
      .set(auth)
      .send({
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        description: 'Very private description text',
      })
      .expect(200);
    await http()
      .patch(`${p}/tasks/${task.id}`)
      .set(auth)
      .send({ assigneeId: me.id })
      .expect(200);

    const items = (await history(`?entityType=Task&entityId=${task.id}`)).items;
    const kinds = items.map((i) => `${i.entityType}:${i.action}`);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'Task:CREATE',
        'Task:UPDATE',
        'TaskAssignee:CREATE',
      ]),
    );
    const edit = items.find(
      (i) =>
        i.entityType === 'Task' &&
        i.action === 'UPDATE' &&
        i.changes?.some((c) => c.field === 'status'),
    )!;
    expect(edit.changes).toEqual(
      expect.arrayContaining([
        { field: 'status', from: 'TODO', to: 'IN_PROGRESS' },
        { field: 'priority', from: 'MEDIUM', to: 'HIGH' },
        { field: 'description', changed: true },
      ]),
    );
    expect(JSON.stringify(items)).not.toContain(
      'Very private description text',
    );
    const assign = items.find((i) => i.entityType === 'TaskAssignee')!;
    expect(assign.subject).toEqual({ type: 'Task', id: task.id });
  });

  it('covers projects, sprints and members too, and is scoped to the project', async () => {
    const { p, auth, org, owner, history } = await setup('Wide');
    const other = await createProject(owner.accessToken, org.slug, 'OTH');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Wide Member',
    );
    await http()
      .patch(p)
      .set(auth)
      .send({ sprintsEnabled: true, name: 'Renamed project' })
      .expect(200);
    await http()
      .post(`${p}/members`)
      .set(auth)
      .send({ userId: await getUserId(member.email), role: 'VIEWER' })
      .expect(201);
    const sprint = (
      await http()
        .post(`${p}/sprints`)
        .set(auth)
        .send({
          name: 'S1',
          startDate: '2026-10-01T00:00:00.000Z',
          endDate: '2026-10-14T00:00:00.000Z',
        })
        .expect(201)
    ).body.data;
    await http().post(`${p}/sprints/${sprint.id}/start`).set(auth).expect(200);
    await http()
      .patch(`${API_PREFIX}/organizations/${org.slug}/projects/${other.key}`)
      .set(auth)
      .send({ name: 'Other renamed' })
      .expect(200);

    const items = (await history()).items;
    const has = (type: string, action: string) =>
      items.some((i) => i.entityType === type && i.action === action);
    expect(has('Project', 'UPDATE')).toBe(true);
    expect(has('ProjectMember', 'CREATE')).toBe(true);
    expect(has('Sprint', 'CREATE')).toBe(true);
    const started = items.find(
      (i) =>
        i.entityType === 'Sprint' &&
        i.action === 'UPDATE' &&
        i.changes?.some((c) => c.field === 'status'),
    )!;
    expect(started.changes).toEqual(
      expect.arrayContaining([
        { field: 'status', from: 'PLANNED', to: 'ACTIVE' },
      ]),
    );
    // Another project's change is not in this project's history.
    expect(items.some((i) => i.label?.includes('Other renamed'))).toBe(false);
  });

  it('pages newest first without gaps or repeats, and filters by type, action and person', async () => {
    const { p, auth, owner, org, history } = await setup('Page');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Page Member',
    );
    for (let i = 1; i <= 5; i++)
      await http()
        .post(`${p}/risks`)
        .set(auth)
        .send({ type: 'RISK', title: `Risk ${i}`, probability: 1, impact: 1 })
        .expect(201);
    await http()
      .post(`${p}/risks`)
      .set({ Authorization: `Bearer ${member.accessToken}` })
      .send({ type: 'ISSUE', title: 'By member', probability: 1, impact: 1 })
      .expect(201);

    const first = await history('?entityType=RiskIssue&limit=4');
    expect(first.items).toHaveLength(4);
    expect(first.nextCursor).not.toBeNull();
    const second = await history(
      `?entityType=RiskIssue&limit=4&cursor=${first.nextCursor}`,
    );
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    const titles = [...first.items, ...second.items].map((i) => i.label);
    expect(new Set(titles).size).toBe(6);
    expect(titles[0]).toBe('By member'); // newest first

    const memberId = await getUserId(member.email);
    expect(
      (await history(`?actorId=${memberId}`)).items.map((i) => i.label),
    ).toEqual(['By member']);
    expect((await history('?action=DELETE')).items).toEqual([]);
    await http().get(`${p}/history?cursor=garbage`).set(auth).expect(400);
    await http().get(`${p}/history?limit=1000`).set(auth).expect(400);
  });

  it('follows who may see the project: viewers read it, outsiders and hidden private projects do not', async () => {
    const { owner, org, p, history, auth } = await setup('Perm');
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Perm Viewer',
    );
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Perm PM',
    );
    const outsider = await registerUser('Perm Outsider');
    await http()
      .post(`${p}/risks`)
      .set(auth)
      .send({ type: 'RISK', title: 'Something', probability: 1, impact: 1 })
      .expect(201);

    expect(
      (await history('', { Authorization: `Bearer ${viewer.accessToken}` }))
        .items.length,
    ).toBeGreaterThan(0);
    await http()
      .get(`${p}/history`)
      .set({ Authorization: `Bearer ${outsider.accessToken}` })
      .expect(403);

    await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set(auth)
      .send({ key: 'SEC', name: 'Secret', isPrivate: true })
      .expect(201);
    const sec = `${API_PREFIX}/organizations/${org.slug}/projects/SEC/history`;
    await http()
      .get(sec)
      .set({ Authorization: `Bearer ${pm.accessToken}` })
      .expect(404);
    await http().get(sec).set(auth).expect(200);
  });

  it('gives owners and admins an organization-wide audit trail, filtered by project, and nobody else', async () => {
    const { owner, org, p, auth } = await setup('Audit');
    const admin = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'ADMIN',
      'Audit Admin',
    );
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Audit Member',
    );
    const two = await createProject(owner.accessToken, org.slug, 'TWO');
    await http()
      .post(`${p}/risks`)
      .set(auth)
      .send({
        type: 'RISK',
        title: 'In project HST',
        probability: 1,
        impact: 1,
      })
      .expect(201);
    await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/projects/${two.key}/risks`)
      .set(auth)
      .send({
        type: 'RISK',
        title: 'In project TWO',
        probability: 1,
        impact: 1,
      })
      .expect(201);
    const audit = `${API_PREFIX}/organizations/${org.slug}/audit`;

    await http()
      .get(audit)
      .set({ Authorization: `Bearer ${member.accessToken}` })
      .expect(403);
    const all = (
      await http()
        .get(audit)
        .set({ Authorization: `Bearer ${admin.accessToken}` })
        .expect(200)
    ).body.data.items as {
      label: string | null;
      projectKey: string | null;
      entityType: string;
    }[];
    expect(
      all.some((i) => i.label === 'In project HST' && i.projectKey === 'HST'),
    ).toBe(true);
    expect(
      all.some((i) => i.label === 'In project TWO' && i.projectKey === 'TWO'),
    ).toBe(true);
    // Members joining and the projects themselves are org-level facts.
    expect(all.some((i) => i.entityType === 'Membership')).toBe(true);
    const onlyTwo = (
      await http().get(`${audit}?projectKey=TWO`).set(auth).expect(200)
    ).body.data.items as { label: string | null }[];
    expect(onlyTwo.some((i) => i.label === 'In project HST')).toBe(false);
    expect(onlyTwo.some((i) => i.label === 'In project TWO')).toBe(true);

    // Another organization never sees any of it.
    const stranger = await registerUser('Audit Stranger');
    const strangerOrg = await createOrg(
      stranger.accessToken,
      'Audit Stranger Org',
    );
    const theirs = (
      await http()
        .get(`${API_PREFIX}/organizations/${strangerOrg.slug}/audit`)
        .set({ Authorization: `Bearer ${stranger.accessToken}` })
        .expect(200)
    ).body.data.items as { label: string | null }[];
    expect(theirs.some((i) => i.label?.startsWith('In project'))).toBe(false);
    await http()
      .get(audit)
      .set({ Authorization: `Bearer ${stranger.accessToken}` })
      .expect(403);
  });

  it('does not starve the connection pool: many transactions at once all succeed and all leave a trail', async () => {
    const { p, auth, history } = await setup('Load');
    // Updating a task is an interactive transaction that also reads the task's state before the write. That read must never
    // need a second connection from the pool the transactions are holding (it did once: they all waited for each other
    // and timed out). The test pool is tiny (4), so a dozen concurrent updates would deadlock if it did.
    const tasks: { id: string }[] = [];
    for (let i = 0; i < 12; i++)
      tasks.push(
        (
          await http()
            .post(`${p}/tasks`)
            .set(auth)
            .send({ title: `Concurrent ${i}` })
            .expect(201)
        ).body.data,
      );
    const responses = await Promise.all(
      tasks.map((t) =>
        http()
          .patch(`${p}/tasks/${t.id}`)
          .set(auth)
          .send({ status: 'IN_PROGRESS' }),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual(Array(12).fill(200));
    const trail = await history('?entityType=Task&action=UPDATE&limit=100');
    expect(
      trail.items.filter((i) =>
        i.changes?.some((c) => c.field === 'status' && c.to === 'IN_PROGRESS'),
      ),
    ).toHaveLength(12);
  });

  it('keeps the trail, without the person’s name, when the person who made a change deletes their account', async () => {
    const { owner, org, p, history } = await setup('Gone');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Gone Member',
    );
    await http()
      .post(`${p}/risks`)
      .set({ Authorization: `Bearer ${member.accessToken}` })
      .send({
        type: 'RISK',
        title: 'Raised by someone who left',
        probability: 1,
        impact: 1,
      })
      .expect(201);
    await http()
      .delete(`${API_PREFIX}/users/me`)
      .set({ Authorization: `Bearer ${member.accessToken}` })
      .send({ password: 'Password123' })
      .expect(204);
    const entry = (
      await history('?entityType=RiskIssue', {
        Authorization: `Bearer ${owner.accessToken}`,
      })
    ).items.find((i) => i.label === 'Raised by someone who left');
    expect(entry).toBeDefined();
    // The account is anonymised, so the trail shows the placeholder name — never the person's name.
    expect(entry!.actor).not.toBeNull();
    expect(entry!.actor!.fullName).not.toBe('Gone Member');
  });
});

describe('Feedback', () => {
  const http = () => request(app.getHttpServer());

  async function registerAdmin(): Promise<{
    accessToken: string;
    email: string;
  }> {
    const email = 'feedback-admin@example.com';
    const res = await http()
      .post(`${API_PREFIX}/auth/register`)
      .send({ email, password: 'Password123', fullName: 'Feedback Admin' });
    if (res.status === 201)
      return { accessToken: res.body.data.accessToken, email };
    // Already registered by an earlier test in this describe block.
    const login = await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email, password: 'Password123' })
      .expect(200);
    return { accessToken: login.body.data.accessToken, email };
  }

  it('lets any signed-in user submit feedback, but only the configured admin read or triage it', async () => {
    const admin = await registerAdmin();
    const someone = await registerUser('Regular User');

    const created = await http()
      .post(`${API_PREFIX}/feedback`)
      .set('Authorization', `Bearer ${someone.accessToken}`)
      .send({ category: 'IDEA', message: 'Thêm bộ lọc theo người phụ trách' })
      .expect(201);
    expect(created.body.data.status).toBe('NEW');
    expect(created.body.data.user.email).toBe(someone.email);

    await http()
      .get(`${API_PREFIX}/feedback`)
      .set('Authorization', `Bearer ${someone.accessToken}`)
      .expect(403);

    const list = await http()
      .get(`${API_PREFIX}/feedback`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    const mine = list.body.data.find(
      (f: { id: string }) => f.id === created.body.data.id,
    );
    expect(mine).toBeDefined();

    await http()
      .patch(`${API_PREFIX}/feedback/${created.body.data.id}`)
      .set('Authorization', `Bearer ${someone.accessToken}`)
      .send({ status: 'DONE' })
      .expect(403);

    const updated = await http()
      .patch(`${API_PREFIX}/feedback/${created.body.data.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'PLANNED', adminNote: 'Đưa vào sprint sau' })
      .expect(200);
    expect(updated.body.data.status).toBe('PLANNED');
    expect(updated.body.data.adminNote).toBe('Đưa vào sprint sau');
  });

  it("attaches the sender's organization only when they are really a member of it", async () => {
    const someone = await registerUser('Org Sender');
    const org = await createOrg(someone.accessToken, 'Feedback Org');

    const created = await http()
      .post(`${API_PREFIX}/feedback`)
      .set('Authorization', `Bearer ${someone.accessToken}`)
      .send({
        category: 'BUG',
        message: 'Gantt bị lệch',
        organizationSlug: org.slug,
      })
      .expect(201);
    expect(created.body.data.organizationId).toBe(org.id);

    const outsider = await registerUser('Outsider');
    const spoofed = await http()
      .post(`${API_PREFIX}/feedback`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({
        category: 'BUG',
        message: 'Not actually a member',
        organizationSlug: org.slug,
      })
      .expect(201);
    expect(spoofed.body.data.organizationId).toBeNull();
  });
});

describe('Join requests', () => {
  const http = () => request(app.getHttpServer());

  it('lets a non-member request to join by slug, and only an OWNER/ADMIN can review it', async () => {
    const owner = await registerUser('Join Org Owner');
    const org = await createOrg(owner.accessToken, 'Join Target Org');
    const requester = await registerUser('Requester One');

    // Not yet a member: the org's own settings are off-limits.
    await http()
      .get(`${API_PREFIX}/organizations/${org.slug}`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .expect(403);

    const created = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/join-requests`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .send({ message: 'Mình làm cùng nhóm marketing, cho mình tham gia nhé' })
      .expect(201);
    expect(created.body.data.status).toBe('PENDING');
    expect(created.body.data.organizationSlug).toBe(org.slug);

    // Re-sending while still pending is idempotent, not a duplicate row.
    const again = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/join-requests`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .send({})
      .expect(201);
    expect(again.body.data.id).toBe(created.body.data.id);

    // The requester themselves cannot list or decide requests.
    await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/join-requests`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .expect(403);

    const list = await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/join-requests`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].user.email).toBe(requester.email);

    const mineBefore = await http()
      .get(`${API_PREFIX}/join-requests/mine`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .expect(200);
    expect(mineBefore.body.data[0].status).toBe('PENDING');

    const approved = await http()
      .post(
        `${API_PREFIX}/organizations/${org.slug}/join-requests/${created.body.data.id}/approve`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'MEMBER' })
      .expect(201);
    expect(approved.body.data.role).toBe('MEMBER');

    // Now a real member: the org page is reachable.
    await http()
      .get(`${API_PREFIX}/organizations/${org.slug}`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .expect(200);

    // Approving twice is rejected — already decided.
    await http()
      .post(
        `${API_PREFIX}/organizations/${org.slug}/join-requests/${created.body.data.id}/approve`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'MEMBER' })
      .expect(409);

    // Already a member: asking again is rejected outright.
    await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/join-requests`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .send({})
      .expect(409);
  });

  it('lets an OWNER decline a request, and the requester can ask again afterwards', async () => {
    const owner = await registerUser('Decline Org Owner');
    const org = await createOrg(owner.accessToken, 'Decline Target Org');
    const requester = await registerUser('Requester Two');

    const created = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/join-requests`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .send({})
      .expect(201);

    const declined = await http()
      .post(
        `${API_PREFIX}/organizations/${org.slug}/join-requests/${created.body.data.id}/decline`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    expect(declined.body.data.status).toBe('DECLINED');

    // Declined, not a member — asking again re-opens the same request as PENDING.
    const reopened = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/join-requests`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .send({})
      .expect(201);
    expect(reopened.body.data.id).toBe(created.body.data.id);
    expect(reopened.body.data.status).toBe('PENDING');
  });

  it('keeps join requests tenant-isolated: an admin of org B cannot see or decide org A requests', async () => {
    const ownerA = await registerUser('Tenant A Owner');
    const orgA = await createOrg(ownerA.accessToken, 'Tenant A Org');
    const requester = await registerUser('Tenant Requester');
    const created = await http()
      .post(`${API_PREFIX}/organizations/${orgA.slug}/join-requests`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .send({})
      .expect(201);

    const ownerB = await registerUser('Tenant B Owner');
    const orgB = await createOrg(ownerB.accessToken, 'Tenant B Org');

    await http()
      .get(`${API_PREFIX}/organizations/${orgB.slug}/join-requests`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(200)
      .then((res) => expect(res.body.data).toHaveLength(0));

    await http()
      .post(
        `${API_PREFIX}/organizations/${orgB.slug}/join-requests/${created.body.data.id}/approve`,
      )
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({ role: 'MEMBER' })
      .expect(404);
  });
});

describe('Presence: login history and online status', () => {
  const http = () => request(app.getHttpServer());

  it('records a login event on register and on each password login, but not on token refresh', async () => {
    const email = `${uniqueSuffix()}@example.com`;
    const password = 'Password123';
    const reg = await http()
      .post(`${API_PREFIX}/auth/register`)
      .send({ email, password, fullName: 'Presence Tester' })
      .expect(201);
    const accessToken1 = reg.body.data.accessToken as string;

    const afterRegister = await http()
      .get(`${API_PREFIX}/users/me/login-history`)
      .set('Authorization', `Bearer ${accessToken1}`)
      .expect(200);
    expect(afterRegister.body.data).toHaveLength(1);
    expect(afterRegister.body.data[0]).toMatchObject({ method: 'PASSWORD' });

    // A silent refresh must not add another entry.
    await http()
      .post(`${API_PREFIX}/auth/refresh`)
      .set('Cookie', reg.headers['set-cookie'])
      .expect(200);
    const afterRefresh = await http()
      .get(`${API_PREFIX}/users/me/login-history`)
      .set('Authorization', `Bearer ${accessToken1}`)
      .expect(200);
    expect(afterRefresh.body.data).toHaveLength(1);

    // A real second login adds a second entry, newest first.
    const login = await http()
      .post(`${API_PREFIX}/auth/login`)
      .send({ email, password })
      .expect(200);
    const afterLogin = await http()
      .get(`${API_PREFIX}/users/me/login-history`)
      .set('Authorization', `Bearer ${login.body.data.accessToken}`)
      .expect(200);
    expect(afterLogin.body.data).toHaveLength(2);
    expect(
      afterLogin.body.data.every(
        (e: { method: string }) => e.method === 'PASSWORD',
      ),
    ).toBe(true);
  });

  it('shows an org member as online shortly after an authenticated request, and lets only an OWNER/ADMIN read the org-wide login history', async () => {
    const owner = await registerUser('Presence Org Owner');
    const org = await createOrg(owner.accessToken, 'Presence Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Presence Member',
    );

    // The member has now made at least one authenticated request (accepting the invite) — presence.touch()
    // fires-and-forgets a DB write, so give it a brief moment to land before reading it back.
    await new Promise((resolve) => setTimeout(resolve, 200));

    const members = await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const memberEntry = members.body.data.find(
      (m: { user?: { email: string } }) => m.user?.email === member.email,
    );
    expect(memberEntry.online).toBe(true);
    expect(memberEntry.lastActiveAt).not.toBeNull();

    await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/audit/logins`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .expect(403);

    const logins = await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/audit/logins`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const emails = logins.body.data.map(
      (e: { user: { email: string } }) => e.user.email,
    );
    expect(emails).toEqual(expect.arrayContaining([owner.email, member.email]));
  });
});

describe('Character auto-assignment on joining an organization', () => {
  const http = () => request(app.getHttpServer());
  const meCharacter = async (accessToken: string): Promise<string> =>
    (
      await http()
        .get(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200)
    ).body.data.mascotCharacter;

  it('accepting an invite reassigns a colliding default character instead of leaving two members both on "fox"', async () => {
    const owner = await registerUser('Character Owner');
    const org = await createOrg(owner.accessToken, 'Character Org');
    expect(await meCharacter(owner.accessToken)).toBe('fox'); // both new accounts start on the same default

    const invitee = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Character Invitee',
    );

    expect(await meCharacter(owner.accessToken)).toBe('fox'); // the existing member is left untouched
    expect(await meCharacter(invitee.accessToken)).not.toBe('fox');
  });

  it('approving a join request reassigns a colliding default character the same way', async () => {
    const owner = await registerUser('Join Character Owner');
    const org = await createOrg(owner.accessToken, 'Join Character Org');
    const requester = await registerUser('Join Character Requester');

    const created = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/join-requests`)
      .set('Authorization', `Bearer ${requester.accessToken}`)
      .send({})
      .expect(201);
    await http()
      .post(
        `${API_PREFIX}/organizations/${org.slug}/join-requests/${created.body.data.id}/approve`,
      )
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'MEMBER' })
      .expect(201);

    expect(await meCharacter(requester.accessToken)).not.toBe('fox');
  });

  it('does not touch a character that is already free in the org being joined', async () => {
    const owner = await registerUser('Free Character Owner');
    const org = await createOrg(owner.accessToken, 'Free Character Org');
    const invitee = await registerUser('Free Character Invitee');
    // Give the invitee a distinct character before they join anything.
    await http()
      .patch(`${API_PREFIX}/users/me/preferences`)
      .set('Authorization', `Bearer ${invitee.accessToken}`)
      .send({ mascotCharacter: 'panda' })
      .expect(200);

    const invite = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/invites`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: invitee.email, role: 'MEMBER' })
      .expect(201);
    await http()
      .post(`${API_PREFIX}/invites/accept`)
      .set('Authorization', `Bearer ${invitee.accessToken}`)
      .send({ token: invite.body.data.rawToken })
      .expect(200);

    expect(await meCharacter(invitee.accessToken)).toBe('panda');
  });
});

describe('Products', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('only OWNER/ADMIN/PM can create a product, a MEMBER can read it, and the key must be unique in the org', async () => {
    const owner = await registerUser('Product Owner');
    const org = await createOrg(owner.accessToken, 'Product Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Product Member',
    );
    const base = `${API_PREFIX}/organizations/${org.slug}/products`;

    await http()
      .post(base)
      .set(asUser(member))
      .send({ key: 'CRM', name: 'CRM Suite' })
      .expect(403);

    const created = await http()
      .post(base)
      .set(asUser(owner))
      .send({ key: 'CRM', name: 'CRM Suite' })
      .expect(201);
    expect(created.body.data.status).toBe('ACTIVE');

    await http()
      .post(base)
      .set(asUser(owner))
      .send({ key: 'CRM', name: 'Duplicate key' })
      .expect(409);

    const read = await http()
      .get(`${base}/CRM`)
      .set(asUser(member))
      .expect(200);
    expect(read.body.data.name).toBe('CRM Suite');

    const list = await http().get(base).set(asUser(member)).expect(200);
    expect(list.body.data.map((p: { key: string }) => p.key)).toContain('CRM');
  });
});

describe('Programs', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('lists programs and projects most urgent first, and a priority change reorders them', async () => {
    const owner = await registerUser('Priority Owner');
    const org = await createOrg(owner.accessToken, 'Priority Org');
    const projects = `${API_PREFIX}/organizations/${org.slug}/projects`;
    const programs = `${API_PREFIX}/organizations/${org.slug}/programs`;
    const make = (url: string, key: string, priority?: string) =>
      http()
        .post(url)
        .set(asUser(owner))
        .send({ key, name: key, priority })
        .expect(201);
    const keys = async (url: string) =>
      (
        (await http().get(url).set(asUser(owner)).expect(200)).body.data as {
          key: string;
        }[]
      ).map((p) => p.key);

    await make(projects, 'LOWP', 'LOW');
    await make(projects, 'MIDP'); // defaults to MEDIUM
    await make(projects, 'HOTP', 'CRITICAL');
    await make(projects, 'HIGP', 'HIGH');
    expect(await keys(projects)).toEqual(['HOTP', 'HIGP', 'MIDP', 'LOWP']);

    await http()
      .patch(`${projects}/LOWP`)
      .set(asUser(owner))
      .send({ priority: 'CRITICAL' })
      .expect(200);
    // Same priority: the newer project comes first.
    expect((await keys(projects)).slice(0, 2)).toEqual(['HOTP', 'LOWP']);

    const low = await make(programs, 'PGLOW', 'LOW');
    expect(low.body.data.priority).toBe('LOW');
    await make(programs, 'PGMID');
    await make(programs, 'PGHIGH', 'HIGH');
    expect(await keys(programs)).toEqual(['PGHIGH', 'PGMID', 'PGLOW']);
    await http()
      .patch(`${programs}/PGLOW`)
      .set(asUser(owner))
      .send({ priority: 'CRITICAL' })
      .expect(200);
    expect(await keys(programs)).toEqual(['PGLOW', 'PGHIGH', 'PGMID']);

    // Inside a program, its projects follow the same order.
    for (const key of ['MIDP', 'HIGP', 'HOTP'])
      await http()
        .post(`${programs}/PGMID/projects`)
        .set(asUser(owner))
        .send({
          projectId: (
            await http()
              .get(`${projects}/${key}`)
              .set(asUser(owner))
              .expect(200)
          ).body.data.id,
        })
        .expect(201);
    const detail = await http()
      .get(`${programs}/PGMID`)
      .set(asUser(owner))
      .expect(200);
    expect(
      (detail.body.data.projects as { key: string }[]).map((p) => p.key),
    ).toEqual(['HOTP', 'HIGP', 'MIDP']);
  });

  it("PMs run programs; a member manager may edit but not delete; private projects stay out of others' roll-ups", async () => {
    const owner = await registerUser('Program Owner');
    const org = await createOrg(owner.accessToken, 'Program Org');
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Program Member',
    );
    const base = `${API_PREFIX}/organizations/${org.slug}/programs`;
    const erp = await createProject(owner.accessToken, org.slug, 'ERP');
    const secret = await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set(asUser(owner))
      .send({ key: 'SEC', name: 'Secret', isPrivate: true })
      .expect(201);

    await http()
      .post(base)
      .set(asUser(member))
      .send({ key: 'CDS', name: 'Chuyển đổi số' })
      .expect(403);

    const created = await http()
      .post(base)
      .set(asUser(owner))
      .send({
        key: 'CDS',
        name: 'Chuyển đổi số',
        managerId: await getUserId(member.email),
        projectIds: [erp.id, secret.body.data.id],
      })
      .expect(201);
    expect(created.body.data.rollup.projectCount).toBe(2);
    await http()
      .post(base)
      .set(asUser(owner))
      .send({ key: 'CDS', name: 'Trùng mã' })
      .expect(409);

    // The member can't see the private project, so it is not in their view of the program.
    const seen = await http()
      .get(`${base}/CDS`)
      .set(asUser(member))
      .expect(200);
    expect(seen.body.data.projects.map((p: { key: string }) => p.key)).toEqual([
      'ERP',
    ]);
    expect(seen.body.data.canManage).toBe(true);

    // As its manager the member edits it, but can't add a project they can't see, nor delete it.
    await http()
      .patch(`${base}/CDS`)
      .set(asUser(member))
      .send({ status: 'ON_HOLD' })
      .expect(200);
    const other = await createProject(owner.accessToken, org.slug, 'CRM');
    await http()
      .post(`${base}/CDS/projects`)
      .set(asUser(member))
      .send({ projectId: secret.body.data.id })
      .expect(400);
    await http()
      .post(`${base}/CDS/projects`)
      .set(asUser(member))
      .send({ projectId: other.id })
      .expect(201);
    await http().delete(`${base}/CDS`).set(asUser(member)).expect(403);

    // A project of another organization can't be put in.
    const stranger = await registerUser('Program Stranger');
    const otherOrg = await createOrg(stranger.accessToken, 'Other Program Org');
    const foreign = await createProject(
      stranger.accessToken,
      otherOrg.slug,
      'FOR',
    );
    await http()
      .post(`${base}/CDS/projects`)
      .set(asUser(owner))
      .send({ projectId: foreign.id })
      .expect(400);
    await http()
      .patch(`${API_PREFIX}/organizations/${org.slug}/projects/ERP`)
      .set(asUser(owner))
      .send({ programId: created.body.data.id })
      .expect(200);
    await http()
      .patch(`${API_PREFIX}/organizations/${otherOrg.slug}/projects/FOR`)
      .set(asUser(stranger))
      .send({ programId: created.body.data.id })
      .expect(400);

    // Deleting the program keeps its projects.
    await http().delete(`${base}/CDS`).set(asUser(owner)).expect(204);
    const project = await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/projects/ERP`)
      .set(asUser(owner))
      .expect(200);
    expect(project.body.data.programId).toBeNull();
  });
});

describe('Product research & spawning a project', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  async function createProduct(
    accessToken: string,
    orgSlug: string,
    key: string,
  ): Promise<{ key: string }> {
    const res = await http()
      .post(`${API_PREFIX}/organizations/${orgSlug}/products`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ key, name: `${key} Product` })
      .expect(201);
    return res.body.data;
  }

  it('gates editing/approving by role, reverts to DRAFT on edit-after-approve, and blocks spawning a project until approved', async () => {
    const owner = await registerUser('Research Owner');
    const org = await createOrg(owner.accessToken, 'Research Org');
    const product = await createProduct(owner.accessToken, org.slug, 'NPD');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Research PM',
    );
    const member = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Research Member',
    );

    const base = `${API_PREFIX}/organizations/${org.slug}/products/${product.key}`;

    const empty = await http()
      .get(`${base}/research`)
      .set(asUser(owner))
      .expect(200);
    expect(empty.body.data).toBeNull();

    // MEMBER cannot edit the research/design doc.
    await http()
      .put(`${base}/research`)
      .set(asUser(member))
      .send({ background: 'Should be forbidden' })
      .expect(403);

    // PM can save it (edit-level role).
    const saved = await http()
      .put(`${base}/research`)
      .set(asUser(pm))
      .send({
        background: 'Khảo sát nhu cầu khách hàng',
        proposedSolution: 'Nền tảng SaaS mới',
      })
      .expect(200);
    expect(saved.body.data.status).toBe('DRAFT');

    // PM cannot approve (sponsor-only).
    await http().post(`${base}/research/approve`).set(asUser(pm)).expect(403);

    // Spawning a project is blocked while the doc is still DRAFT.
    await http()
      .post(`${base}/spawn-project`)
      .set(asUser(owner))
      .send({ key: 'NPDAPP', name: 'NPD App' })
      .expect(400);

    // OWNER approves it.
    const approved = await http()
      .post(`${base}/research/approve`)
      .set(asUser(owner))
      .expect(201);
    expect(approved.body.data.status).toBe('APPROVED');

    // Editing the approved doc reverts it to DRAFT again.
    const edited = await http()
      .put(`${base}/research`)
      .set(asUser(pm))
      .send({ background: 'Phạm vi đã thay đổi' })
      .expect(200);
    expect(edited.body.data.status).toBe('DRAFT');
    expect(edited.body.data.approvedById).toBeNull();

    // Re-approve, then spawn a project successfully.
    await http()
      .post(`${base}/research/approve`)
      .set(asUser(owner))
      .expect(201);
    const spawned = await http()
      .post(`${base}/spawn-project`)
      .set(asUser(owner))
      .send({ key: 'NPDAPP', name: 'NPD App' })
      .expect(201);
    expect(spawned.body.data.key).toBe('NPDAPP');
    expect(spawned.body.data.productId).toBeTruthy();

    // The new project shows up under the product's spawned-projects list.
    const projects = await http()
      .get(`${base}/projects`)
      .set(asUser(owner))
      .expect(200);
    expect(projects.body.data).toHaveLength(1);
    expect(projects.body.data[0].key).toBe('NPDAPP');

    // And it's a real, independently usable project.
    const fetched = await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/projects/NPDAPP`)
      .set(asUser(owner))
      .expect(200);
    expect(fetched.body.data.productId).toBe(spawned.body.data.productId);
  });
});

describe('Products across organizations and in the audit trail', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('keeps products tenant-isolated and records product + research changes in the org audit trail', async () => {
    const owner = await registerUser('Iso Product Owner');
    const org = await createOrg(owner.accessToken, 'Iso Product Org');
    const base = `${API_PREFIX}/organizations/${org.slug}/products`;
    await http()
      .post(base)
      .set(asUser(owner))
      .send({ key: 'ISO', name: 'Isolated Product' })
      .expect(201);
    await http()
      .put(`${base}/ISO/research`)
      .set(asUser(owner))
      .send({ background: 'Nội bộ' })
      .expect(200);

    // An owner of another org sees nothing of it — not through their own org's URL, nor through ours.
    const stranger = await registerUser('Iso Product Stranger');
    const strangerOrg = await createOrg(
      stranger.accessToken,
      'Iso Product Stranger Org',
    );
    const theirBase = `${API_PREFIX}/organizations/${strangerOrg.slug}/products`;
    const theirList = await http()
      .get(theirBase)
      .set(asUser(stranger))
      .expect(200);
    expect(theirList.body.data).toHaveLength(0);
    await http().get(`${theirBase}/ISO`).set(asUser(stranger)).expect(404);
    await http()
      .get(`${theirBase}/ISO/research`)
      .set(asUser(stranger))
      .expect(404);
    await http().get(`${base}/ISO`).set(asUser(stranger)).expect(403);

    // Both the product and its research doc leave a trail at the org level.
    const items = (
      await http()
        .get(`${API_PREFIX}/organizations/${org.slug}/audit`)
        .set(asUser(owner))
        .expect(200)
    ).body.data.items as {
      entityType: string;
      label: string | null;
      projectKey: string | null;
    }[];
    expect(
      items.some(
        (i) =>
          i.entityType === 'Product' &&
          i.label === 'ISO Isolated Product' &&
          i.projectKey === null,
      ),
    ).toBe(true);
    expect(items.some((i) => i.entityType === 'ProductResearch')).toBe(true);
  });
});

describe('HR: departments and the organization chart', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('lets only OWNER/ADMIN shape the chart, every member read it, and refuses loops and non-empty deletes', async () => {
    const owner = await registerUser('HR Owner');
    const org = await createOrg(owner.accessToken, 'HR Chart Org');
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'HR PM',
    );
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'HR Viewer',
    );
    const depts = `${API_PREFIX}/organizations/${org.slug}/departments`;
    const emps = `${API_PREFIX}/organizations/${org.slug}/employees`;

    // Even a PM cannot change the chart.
    await http().post(depts).set(asUser(pm)).send({ name: 'Nope' }).expect(403);
    await http()
      .post(emps)
      .set(asUser(pm))
      .send({ fullName: 'Nope' })
      .expect(403);

    const board = (
      await http()
        .post(depts)
        .set(asUser(owner))
        .send({ name: 'Ban Giám đốc', code: 'BGD' })
        .expect(201)
    ).body.data;
    const tech = (
      await http()
        .post(depts)
        .set(asUser(owner))
        .send({ name: 'Khối Công nghệ', code: 'TECH', parentId: board.id })
        .expect(201)
    ).body.data;
    const team = (
      await http()
        .post(depts)
        .set(asUser(owner))
        .send({ name: 'Nhóm Backend', parentId: tech.id })
        .expect(201)
    ).body.data;
    await http()
      .post(depts)
      .set(asUser(owner))
      .send({ name: 'Trùng mã', code: 'TECH' })
      .expect(409);

    // A department cannot go under itself or its own descendant.
    await http()
      .patch(`${depts}/${board.id}`)
      .set(asUser(owner))
      .send({ parentId: team.id })
      .expect(400);
    await http()
      .patch(`${depts}/${tech.id}`)
      .set(asUser(owner))
      .send({ parentId: tech.id })
      .expect(400);

    const ceo = (
      await http()
        .post(emps)
        .set(asUser(owner))
        .send({
          fullName: 'Nguyễn Văn A',
          jobTitle: 'CEO',
          departmentId: board.id,
          employeeCode: 'NV001',
        })
        .expect(201)
    ).body.data;
    const cto = (
      await http()
        .post(emps)
        .set(asUser(owner))
        .send({
          fullName: 'Trần Thị B',
          jobTitle: 'CTO',
          departmentId: tech.id,
          managerId: ceo.id,
          startDate: '2025-03-01',
          contractType: 'INDEFINITE',
        })
        .expect(201)
    ).body.data;
    expect(cto.startDate).toBe('2025-03-01');
    const dev = (
      await http()
        .post(emps)
        .set(asUser(owner))
        .send({
          fullName: 'Lê Văn C',
          departmentId: team.id,
          managerId: cto.id,
        })
        .expect(201)
    ).body.data;
    await http()
      .post(emps)
      .set(asUser(owner))
      .send({ fullName: 'Trùng mã NV', employeeCode: 'NV001' })
      .expect(409);

    // Reporting lines cannot loop either: the CEO cannot report to someone below them, nor to themselves.
    await http()
      .patch(`${emps}/${ceo.id}`)
      .set(asUser(owner))
      .send({ managerId: dev.id })
      .expect(400);
    await http()
      .patch(`${emps}/${ceo.id}`)
      .set(asUser(owner))
      .send({ managerId: ceo.id })
      .expect(400);
    await http()
      .patch(`${emps}/${dev.id}`)
      .set(asUser(owner))
      .send({ startDate: '2026-05-01', endDate: '2026-04-01' })
      .expect(400);

    await http()
      .patch(`${depts}/${tech.id}`)
      .set(asUser(owner))
      .send({ headId: cto.id })
      .expect(200);

    // A department with sub-departments or people cannot be deleted.
    await http().delete(`${depts}/${tech.id}`).set(asUser(owner)).expect(409);
    await http().delete(`${depts}/${team.id}`).set(asUser(owner)).expect(409);

    // A viewer reads the whole chart (work information only).
    const seenDepts = (await http().get(depts).set(asUser(viewer)).expect(200))
      .body.data;
    expect(seenDepts).toHaveLength(3);
    expect(seenDepts.find((d: { id: string }) => d.id === tech.id).headId).toBe(
      cto.id,
    );
    const seenEmps = (await http().get(emps).set(asUser(viewer)).expect(200))
      .body.data;
    expect(seenEmps).toHaveLength(3);
    expect(seenEmps[0]).not.toHaveProperty('idNumber');
    await http()
      .get(`${emps}/${cto.id}/personal`)
      .set(asUser(viewer))
      .expect(403);

    // Deleting the CTO frees their report and their department head seat.
    await http().delete(`${emps}/${cto.id}`).set(asUser(owner)).expect(204);
    const after = (
      await http().get(`${emps}/${dev.id}`).set(asUser(owner)).expect(200)
    ).body.data;
    expect(after.managerId).toBeNull();
    const techAfter = (
      await http().get(depts).set(asUser(owner)).expect(200)
    ).body.data.find((d: { id: string }) => d.id === tech.id);
    expect(techAfter.headId).toBeNull();

    // Another organization sees none of it, even with the ids.
    const stranger = await registerUser('HR Stranger');
    const strangerOrg = await createOrg(
      stranger.accessToken,
      'HR Stranger Org',
    );
    const theirEmps = `${API_PREFIX}/organizations/${strangerOrg.slug}/employees`;
    expect(
      (await http().get(theirEmps).set(asUser(stranger)).expect(200)).body.data,
    ).toHaveLength(0);
    await http()
      .get(`${theirEmps}/${dev.id}`)
      .set(asUser(stranger))
      .expect(404);
    await http()
      .get(`${theirEmps}/${dev.id}/personal`)
      .set(asUser(stranger))
      .expect(404);
    await http()
      .patch(
        `${API_PREFIX}/organizations/${strangerOrg.slug}/departments/${team.id}`,
      )
      .set(asUser(stranger))
      .send({ name: 'Hijack' })
      .expect(404);
    await http()
      .post(theirEmps)
      .set(asUser(stranger))
      .send({ fullName: 'Cross-org manager', managerId: dev.id })
      .expect(400);
    await http().get(depts).set(asUser(stranger)).expect(403);
  });
});

describe('HR: personal and identity information', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('is readable/editable by OWNER/ADMIN and the person only, stores identity numbers encrypted, and keeps no values in history', async () => {
    const owner = await registerUser('Personal Owner');
    const org = await createOrg(owner.accessToken, 'HR Personal Org');
    const alice = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Alice Member',
    );
    const bob = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Bob Member',
    );
    const admin = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'ADMIN',
      'HR Admin',
    );
    const emps = `${API_PREFIX}/organizations/${org.slug}/employees`;

    // One record per member, prefilled from their account; running it again creates nothing.
    const synced = await http()
      .post(`${emps}/sync-members`)
      .set(asUser(admin))
      .expect(201);
    expect(synced.body.data.created).toBe(4);
    expect(
      (await http().post(`${emps}/sync-members`).set(asUser(admin)).expect(201))
        .body.data.created,
    ).toBe(0);
    const all = (await http().get(emps).set(asUser(alice)).expect(200)).body
      .data as {
      id: string;
      fullName: string;
      userId: string | null;
      workEmail: string | null;
    }[];
    const aliceRec = all.find((e) => e.fullName === 'Alice Member')!;
    const bobRec = all.find((e) => e.fullName === 'Bob Member')!;
    expect(aliceRec.workEmail).toBe(alice.email);

    // Linking a second record to the same account is refused.
    await http()
      .post(emps)
      .set(asUser(owner))
      .send({ fullName: 'Alice again', userId: aliceRec.userId })
      .expect(409);

    // Alice edits her own personal information…
    const saved = await http()
      .put(`${emps}/${aliceRec.id}/personal`)
      .set(asUser(alice))
      .send({
        dateOfBirth: '1995-07-20',
        gender: 'FEMALE',
        personalPhone: '0901234567',
        idNumber: '079195001234',
        bankAccountNumber: '1903456789012',
        bankName: 'Techcombank',
      })
      .expect(200);
    expect(saved.body.data.idNumber).toBe('079195001234');
    expect(saved.body.data.identityAvailable).toBe(true);

    // …but Bob can neither read nor change it, nor can Alice touch Bob's.
    await http()
      .get(`${emps}/${aliceRec.id}/personal`)
      .set(asUser(bob))
      .expect(403);
    await http()
      .put(`${emps}/${aliceRec.id}/personal`)
      .set(asUser(bob))
      .send({ address: 'x' })
      .expect(403);
    await http()
      .get(`${emps}/${bobRec.id}/personal`)
      .set(asUser(alice))
      .expect(403);
    // Nor may she change her own work record (that is OWNER/ADMIN's).
    await http()
      .patch(`${emps}/${aliceRec.id}`)
      .set(asUser(alice))
      .send({ jobTitle: 'CEO' })
      .expect(403);

    // An ADMIN reads it, decrypted.
    const read = await http()
      .get(`${emps}/${aliceRec.id}/personal`)
      .set(asUser(admin))
      .expect(200);
    expect(read.body.data.bankAccountNumber).toBe('1903456789012');
    expect(read.body.data.dateOfBirth).toBe('1995-07-20');

    // At rest the identity numbers are ciphertext.
    const prisma = app.get(PrismaService);
    const row = await prisma.audit.employeePersonal.findUniqueOrThrow({
      where: { employeeId: aliceRec.id },
    });
    expect(row.idNumber).toMatch(/^v1:/);
    expect(row.idNumber).not.toContain('079195001234');
    expect(row.bankAccountNumber).not.toContain('1903456789012');
    expect(row.personalPhone).toBe('0901234567');

    // The change history records that it changed, never the values.
    const history = await prisma.audit.entityHistory.findMany({
      where: { entityType: 'EmployeePersonal', entityId: row.id },
    });
    expect(history.length).toBeGreaterThan(0);
    const trail = JSON.stringify(history);
    for (const secret of [
      '079195001234',
      '1903456789012',
      '0901234567',
      '1995-07-20',
      'Techcombank',
    ]) {
      expect(trail).not.toContain(secret);
    }

    // The organization export (OWNER/ADMIN) carries it; Alice's own export does too.
    const orgExport = await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/export`)
      .set(asUser(owner))
      .expect(200);
    const exported = (orgExport.body.data ?? orgExport.body).employees.find(
      (e: { id: string }) => e.id === aliceRec.id,
    );
    expect(exported.personal.idNumber).toBe('079195001234');
    const myExport = await http()
      .get(`${API_PREFIX}/users/me/export`)
      .set(asUser(alice))
      .expect(200);
    const mine = (myExport.body.data ?? myExport.body).hrRecords;
    expect(mine).toHaveLength(1);
    expect(mine[0].personal.bankAccountNumber).toBe('1903456789012');

    // Removing Alice from the organization keeps her HR record but unlinks it — she loses access.
    const members = (
      await http()
        .get(`${API_PREFIX}/organizations/${org.slug}/members`)
        .set(asUser(owner))
        .expect(200)
    ).body.data as { id: string; userId: string }[];
    const aliceMembership = members.find((m) => m.userId === aliceRec.userId)!;
    await http()
      .delete(
        `${API_PREFIX}/organizations/${org.slug}/members/${aliceMembership.id}`,
      )
      .set(asUser(owner))
      .expect((res) => expect([200, 204]).toContain(res.status));
    const kept = (
      await http().get(`${emps}/${aliceRec.id}`).set(asUser(owner)).expect(200)
    ).body.data;
    expect(kept.userId).toBeNull();
    expect(kept.fullName).toBe('Alice Member');
  });
});

describe('Project finance', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('only owners, admins and members granted finance access see or record expenses, and amounts stay out of the activity feed', async () => {
    const owner = await registerUser('Finance Owner');
    const org = await createOrg(owner.accessToken, 'Finance Org');
    const cat = await financeCategoryIds(owner.accessToken, org.slug);
    const admin = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'ADMIN',
      'Finance Admin',
    );
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Finance PM',
    );
    const viewer = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'VIEWER',
      'Finance Accountant',
    );
    await createProject(owner.accessToken, org.slug, 'FIN');
    const expenses = `${API_PREFIX}/organizations/${org.slug}/projects/FIN/expenses`;
    const overview = `${API_PREFIX}/organizations/${org.slug}/finance/overview`;

    // A PM without the grant is refused everywhere, even reading.
    await http().get(expenses).set(asUser(pm)).expect(403);
    await http()
      .post(expenses)
      .set(asUser(pm))
      .send({
        spentOn: '2026-12-01',
        categoryId: cat.OTHER,
        description: 'x',
        amount: 1,
      })
      .expect(403);
    await http().get(overview).set(asUser(pm)).expect(403);

    // Billions of dong fit (more than a 32-bit integer holds).
    const big = await http()
      .post(expenses)
      .set(asUser(owner))
      .send({
        spentOn: '2026-11-15',
        categoryId: cat.OUTSOURCING,
        description: 'Thuê đội phát triển',
        amount: 3_500_000_000,
        vendor: 'Công ty ABC',
        reference: 'HD-0012',
      })
      .expect(201);
    expect(big.body.data).toMatchObject({
      spentOn: '2026-11-15',
      amount: 3_500_000_000,
      vendor: 'Công ty ABC',
    });
    await http()
      .post(expenses)
      .set(asUser(admin))
      .send({
        spentOn: '2026-12-02',
        categoryId: cat.SOFTWARE,
        description: 'License',
        amount: 12_500_000,
      })
      .expect(201);
    // Fractions and non-positive amounts are rejected.
    for (const amount of [0, -5, 10.5])
      await http()
        .post(expenses)
        .set(asUser(owner))
        .send({
          spentOn: '2026-12-02',
          categoryId: cat.OTHER,
          description: 'bad',
          amount,
        })
        .expect(400);

    // Granting finance access to a Viewer lets them read and record.
    const members = (
      await http()
        .get(`${API_PREFIX}/organizations/${org.slug}/members`)
        .set(asUser(owner))
        .expect(200)
    ).body.data as { id: string; userId: string; financeAccess: boolean }[];
    const viewerId = await getUserId(viewer.email);
    const viewerMembership = members.find((m) => m.userId === viewerId)!;
    expect(viewerMembership.financeAccess).toBe(false);
    await http().get(expenses).set(asUser(viewer)).expect(403);
    // Only owners/admins may grant it.
    await http()
      .patch(
        `${API_PREFIX}/organizations/${org.slug}/members/${viewerMembership.id}`,
      )
      .set(asUser(pm))
      .send({ financeAccess: true })
      .expect(403);
    const granted = await http()
      .patch(
        `${API_PREFIX}/organizations/${org.slug}/members/${viewerMembership.id}`,
      )
      .set(asUser(admin))
      .send({ financeAccess: true })
      .expect(200);
    expect(granted.body.data).toMatchObject({
      role: 'VIEWER',
      financeAccess: true,
    });

    const list = await http().get(expenses).set(asUser(viewer)).expect(200);
    expect(
      (list.body.data as { description: string }[]).map((e) => e.description),
    ).toEqual(['License', 'Thuê đội phát triển']);
    const edited = await http()
      .patch(`${expenses}/${big.body.data.id}`)
      .set(asUser(viewer))
      .send({ amount: 3_000_000_000, vendor: '' })
      .expect(200);
    expect(edited.body.data).toMatchObject({
      amount: 3_000_000_000,
      vendor: null,
      reference: 'HD-0012',
    });

    const sum = (await http().get(overview).set(asUser(viewer)).expect(200))
      .body.data;
    expect(sum.total).toBe(3_012_500_000);
    expect(sum.count).toBe(2);
    expect(sum.projects).toEqual([
      expect.objectContaining({
        key: 'FIN',
        total: 3_012_500_000,
        count: 2,
        lastSpentOn: '2026-12-02',
      }),
    ]);
    expect(sum.byCategory).toEqual([
      { categoryId: cat.OUTSOURCING, name: 'Thuê ngoài', total: 3_000_000_000 },
      {
        categoryId: cat.SOFTWARE,
        name: 'Phần mềm, dịch vụ',
        total: 12_500_000,
      },
    ]);
    expect(sum.byMonth).toHaveLength(12);

    // Revoking the grant shuts the door again.
    await http()
      .patch(
        `${API_PREFIX}/organizations/${org.slug}/members/${viewerMembership.id}`,
      )
      .set(asUser(owner))
      .send({ financeAccess: false })
      .expect(200);
    await http().get(expenses).set(asUser(viewer)).expect(403);

    // An expense of one project cannot be reached through another.
    await createProject(owner.accessToken, org.slug, 'OTH');
    await http()
      .delete(
        `${API_PREFIX}/organizations/${org.slug}/projects/OTH/expenses/${big.body.data.id}`,
      )
      .set(asUser(owner))
      .expect(404);
    await http()
      .delete(`${expenses}/${big.body.data.id}`)
      .set(asUser(owner))
      .expect(200);

    const feed = await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/activity`)
      .set(asUser(pm))
      .expect(200);
    expect(JSON.stringify(feed.body)).not.toMatch(/License|Thuê đội|Expense/);
  });

  it("keeps another organization's expenses and private projects out of reach", async () => {
    const owner = await registerUser('Finance Owner A');
    const org = await createOrg(owner.accessToken, 'Finance A');
    const cat = await financeCategoryIds(owner.accessToken, org.slug);
    const other = await registerUser('Finance Owner B');
    const orgB = await createOrg(other.accessToken, 'Finance B');
    await createProject(owner.accessToken, org.slug, 'PUB');
    await http()
      .post(`${API_PREFIX}/organizations/${org.slug}/projects`)
      .set(asUser(owner))
      .send({ key: 'SEC', name: 'Secret', isPrivate: true })
      .expect(201);
    for (const key of ['PUB', 'SEC'])
      await http()
        .post(
          `${API_PREFIX}/organizations/${org.slug}/projects/${key}/expenses`,
        )
        .set(asUser(owner))
        .send({
          spentOn: '2026-12-01',
          categoryId: cat.LABOR,
          description: key,
          amount: 1_000_000,
        })
        .expect(201);

    await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/projects/PUB/expenses`)
      .set(asUser(other))
      .expect(403);
    const empty = await http()
      .get(`${API_PREFIX}/organizations/${orgB.slug}/finance/overview`)
      .set(asUser(other))
      .expect(200);
    expect(empty.body.data).toMatchObject({ total: 0, count: 0, projects: [] });

    // A granted member who is not on the private project sees neither it nor its spending.
    const accountant = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Accountant',
    );
    const accountantId = await getUserId(accountant.email);
    const membership = (
      (
        await http()
          .get(`${API_PREFIX}/organizations/${org.slug}/members`)
          .set(asUser(owner))
          .expect(200)
      ).body.data as { id: string; userId: string }[]
    ).find((m) => m.userId === accountantId)!;
    await http()
      .patch(`${API_PREFIX}/organizations/${org.slug}/members/${membership.id}`)
      .set(asUser(owner))
      .send({ financeAccess: true })
      .expect(200);
    const seen = (
      await http()
        .get(`${API_PREFIX}/organizations/${org.slug}/finance/overview`)
        .set(asUser(accountant))
        .expect(200)
    ).body.data;
    expect(seen.total).toBe(1_000_000);
    expect(seen.projects.map((p: { key: string }) => p.key)).toEqual(['PUB']);
    await http()
      .get(`${API_PREFIX}/organizations/${org.slug}/projects/SEC/expenses`)
      .set(asUser(accountant))
      .expect(404);
  });
});

describe('Recurring monthly expenses', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });
  /** The first day of the month `offset` months from the current Vietnam month. */
  const monthStart = (offset: number) => {
    const [y, m] = vnDateKey().split('-').map(Number) as [number, number];
    return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 10);
  };
  const midMonth = (offset: number) => `${monthStart(offset).slice(0, 8)}15`;

  it('writes the months already due at once, then each month; pausing skips, ending stops, deleting keeps what was written', async () => {
    const owner = await registerUser('Recurring Owner');
    const org = await createOrg(owner.accessToken, 'Recurring Org');
    const cat = await financeCategoryIds(owner.accessToken, org.slug);
    const pm = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'PM',
      'Recurring PM',
    );
    await createProject(owner.accessToken, org.slug, 'REC');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/REC`;
    const rules = `${base}/recurring-expenses`;
    const expenseCount = async () =>
      (await http().get(`${base}/expenses`).set(asUser(owner)).expect(200)).body
        .data.length as number;

    await http().get(rules).set(asUser(pm)).expect(403);
    await http()
      .post(rules)
      .set(asUser(owner))
      .send({
        startOn: monthStart(0),
        endOn: monthStart(-1),
        categoryId: cat.OTHER,
        description: 'bad',
        amount: 1,
      })
      .expect(400);

    // Started two months ago on the 1st: this month and the two before are due now.
    const rent = await http()
      .post(rules)
      .set(asUser(owner))
      .send({
        startOn: monthStart(-2),
        categoryId: cat.OUTSOURCING,
        description: 'Thuê văn phòng',
        amount: 10_000_000,
        vendor: 'Toà nhà A',
      })
      .expect(201);
    expect(rent.body.data).toMatchObject({
      status: 'ACTIVE',
      dayOfMonth: 1,
      nextOn: monthStart(1),
      writtenCount: 3,
      writtenTotal: 30_000_000,
    });
    const written = (
      await http().get(`${base}/expenses`).set(asUser(owner)).expect(200)
    ).body.data as {
      spentOn: string;
      recurringExpenseId: string;
      vendor: string;
    }[];
    expect(written.map((e) => e.spentOn)).toEqual([
      monthStart(0),
      monthStart(-1),
      monthStart(-2),
    ]);
    expect(
      written.every((e) => e.recurringExpenseId === rent.body.data.id),
    ).toBe(true);
    expect(written[0]!.vendor).toBe('Toà nhà A');
    // Reading again writes nothing new.
    expect(await expenseCount()).toBe(3);

    // Pause, change the amount, resume: nothing written for the pause, future months use the new amount.
    const ruleUrl = `${rules}/${rent.body.data.id}`;
    const paused = await http()
      .patch(ruleUrl)
      .set(asUser(owner))
      .send({ paused: true, amount: 12_000_000 })
      .expect(200);
    expect(paused.body.data).toMatchObject({
      status: 'PAUSED',
      amount: 12_000_000,
    });
    const resumed = await http()
      .patch(ruleUrl)
      .set(asUser(owner))
      .send({ paused: false })
      .expect(200);
    expect(resumed.body.data).toMatchObject({
      status: 'ACTIVE',
      nextOn: monthStart(1),
      writtenCount: 3,
    });

    // The nightly job (no request context) writes the next months when they come.
    const finance = app.get(FinanceService);
    const inTwoMonths = new Date(`${midMonth(2)}T05:00:00.000Z`);
    expect(
      await finance.materializeDue({}, inTwoMonths),
    ).toBeGreaterThanOrEqual(2);
    const later = (
      await http().get(`${base}/expenses`).set(asUser(owner)).expect(200)
    ).body.data as { spentOn: string; amount: number }[];
    expect(later.slice(0, 2)).toEqual([
      expect.objectContaining({ spentOn: monthStart(2), amount: 12_000_000 }),
      expect.objectContaining({ spentOn: monthStart(1), amount: 12_000_000 }),
    ]);

    // An end date already passed: only the months up to it are written, and it shows as ended.
    const ended = await http()
      .post(rules)
      .set(asUser(owner))
      .send({
        startOn: monthStart(-2),
        endOn: midMonth(-1),
        categoryId: cat.SOFTWARE,
        description: 'Giấy phép',
        amount: 1_000_000,
      })
      .expect(201);
    expect(ended.body.data).toMatchObject({ status: 'ENDED', writtenCount: 2 });
    // Removing the end date revives it and catches up the current month.
    const revived = await http()
      .patch(`${rules}/${ended.body.data.id}`)
      .set(asUser(owner))
      .send({ endOn: null })
      .expect(200);
    expect(revived.body.data).toMatchObject({
      status: 'ACTIVE',
      writtenCount: 3,
    });

    // A future start writes nothing yet.
    const future = await http()
      .post(rules)
      .set(asUser(owner))
      .send({
        startOn: midMonth(3),
        categoryId: cat.LABOR,
        description: 'Thuê thêm người',
        amount: 20_000_000,
      })
      .expect(201);
    expect(future.body.data).toMatchObject({
      writtenCount: 0,
      nextOn: midMonth(3),
      dayOfMonth: 15,
    });

    const overview = (
      await http()
        .get(`${API_PREFIX}/organizations/${org.slug}/finance/overview`)
        .set(asUser(owner))
        .expect(200)
    ).body.data;
    expect(overview.recurringMonthly).toBe(12_000_000 + 1_000_000 + 20_000_000);

    // Deleting a rule keeps the expenses it wrote, unlinked.
    const before = await expenseCount();
    await http().delete(ruleUrl).set(asUser(owner)).expect(200);
    expect(await expenseCount()).toBe(before);
    const list = (await http().get(rules).set(asUser(owner)).expect(200)).body
      .data as { id: string }[];
    expect(list.map((r) => r.id)).not.toContain(rent.body.data.id);
    // A rule of one project cannot be reached through another.
    await createProject(owner.accessToken, org.slug, 'OTR');
    await http()
      .patch(
        `${API_PREFIX}/organizations/${org.slug}/projects/OTR/recurring-expenses/${future.body.data.id}`,
      )
      .set(asUser(owner))
      .send({ paused: true })
      .expect(404);
  });
});

describe('Expense payment status and method', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it('defaults to paid, can be flipped, totals the unpaid, and recurring months start unpaid with the rule method', async () => {
    const owner = await registerUser('Payment Owner');
    const org = await createOrg(owner.accessToken, 'Payment Org');
    const cat = await financeCategoryIds(owner.accessToken, org.slug);
    await createProject(owner.accessToken, org.slug, 'PAY');
    const base = `${API_PREFIX}/organizations/${org.slug}/projects/PAY`;
    const today = vnDateKey();

    const paid = await http()
      .post(`${base}/expenses`)
      .set(asUser(owner))
      .send({
        spentOn: today,
        categoryId: cat.SOFTWARE,
        description: 'Bản quyền',
        amount: 2_000_000,
      })
      .expect(201);
    expect(paid.body.data).toMatchObject({
      paymentStatus: 'PAID',
      paymentMethod: null,
    });

    const owed = await http()
      .post(`${base}/expenses`)
      .set(asUser(owner))
      .send({
        spentOn: today,
        categoryId: cat.OUTSOURCING,
        description: 'Thuê ngoài',
        amount: 5_000_000,
        paymentStatus: 'UNPAID',
        paymentMethod: 'BANK_TRANSFER',
      })
      .expect(201);
    expect(owed.body.data).toMatchObject({
      paymentStatus: 'UNPAID',
      paymentMethod: 'BANK_TRANSFER',
    });
    await http()
      .post(`${base}/expenses`)
      .set(asUser(owner))
      .send({
        spentOn: today,
        categoryId: cat.OTHER,
        description: 'x',
        amount: 1,
        paymentMethod: 'CHEQUE',
      })
      .expect(400);

    const rule = await http()
      .post(`${base}/recurring-expenses`)
      .set(asUser(owner))
      .send({
        startOn: today,
        categoryId: cat.OTHER,
        description: 'Thuê văn phòng',
        amount: 3_000_000,
        paymentMethod: 'CASH',
      })
      .expect(201);
    expect(rule.body.data.paymentMethod).toBe('CASH');
    const written = (
      await http().get(`${base}/expenses`).set(asUser(owner)).expect(200)
    ).body.data.find(
      (e: { recurringExpenseId: string | null }) =>
        e.recurringExpenseId === rule.body.data.id,
    );
    expect(written).toMatchObject({
      paymentStatus: 'UNPAID',
      paymentMethod: 'CASH',
    });

    const overview = async () =>
      (
        await http()
          .get(`${API_PREFIX}/organizations/${org.slug}/finance/overview`)
          .set(asUser(owner))
          .expect(200)
      ).body.data;
    expect(await overview()).toMatchObject({
      unpaidTotal: 8_000_000,
      unpaidCount: 2,
    });

    const settled = await http()
      .patch(`${base}/expenses/${owed.body.data.id}`)
      .set(asUser(owner))
      .send({ paymentStatus: 'PAID' })
      .expect(200);
    expect(settled.body.data).toMatchObject({
      paymentStatus: 'PAID',
      paymentMethod: 'BANK_TRANSFER',
    });
    await http()
      .patch(`${base}/expenses/${owed.body.data.id}`)
      .set(asUser(owner))
      .send({ paymentMethod: null })
      .expect(200);
    expect(await overview()).toMatchObject({
      unpaidTotal: 3_000_000,
      unpaidCount: 1,
    });
  });
});

describe('Finance categories', () => {
  const http = () => request(app.getHttpServer());
  const asUser = (u: { accessToken: string }) => ({
    Authorization: `Bearer ${u.accessToken}`,
  });

  it("starts from the defaults; only owners and admins edit them; used ones archive instead of deleting; other organizations' are refused", async () => {
    const owner = await registerUser('Category Owner');
    const org = await createOrg(owner.accessToken, 'Category Org');
    const accountant = await inviteAndAccept(
      owner.accessToken,
      org.slug,
      'MEMBER',
      'Category Accountant',
    );
    await createProject(owner.accessToken, org.slug, 'CAT');
    const categories = `${API_PREFIX}/organizations/${org.slug}/finance/categories`;
    const expenses = `${API_PREFIX}/organizations/${org.slug}/projects/CAT/expenses`;
    type Cat = {
      id: string;
      name: string;
      archived: boolean;
      usageCount: number;
    };

    const defaults = (
      await http().get(categories).set(asUser(owner)).expect(200)
    ).body.data as Cat[];
    expect(defaults.map((c) => c.name)).toEqual([
      'Nhân sự',
      'Thiết bị',
      'Thuê ngoài',
      'Phần mềm, dịch vụ',
      'Đi lại, công tác',
      'Khác',
    ]);

    // A member with finance access reads the list but cannot change it.
    await http().get(categories).set(asUser(accountant)).expect(403);
    const accountantId = await getUserId(accountant.email);
    const membership = (
      (
        await http()
          .get(`${API_PREFIX}/organizations/${org.slug}/members`)
          .set(asUser(owner))
          .expect(200)
      ).body.data as { id: string; userId: string }[]
    ).find((m) => m.userId === accountantId)!;
    await http()
      .patch(`${API_PREFIX}/organizations/${org.slug}/members/${membership.id}`)
      .set(asUser(owner))
      .send({ financeAccess: true })
      .expect(200);
    await http().get(categories).set(asUser(accountant)).expect(200);
    await http()
      .post(categories)
      .set(asUser(accountant))
      .send({ name: 'Marketing' })
      .expect(403);

    // Add, rename (names are unique regardless of case), reorder.
    let list = (
      await http()
        .post(categories)
        .set(asUser(owner))
        .send({ name: '  Marketing ' })
        .expect(201)
    ).body.data as Cat[];
    const marketing = list.find((c) => c.name === 'Marketing')!;
    expect(list.at(-1)!.id).toBe(marketing.id);
    await http()
      .post(categories)
      .set(asUser(owner))
      .send({ name: 'marketing' })
      .expect(409);
    await http()
      .patch(`${categories}/${marketing.id}`)
      .set(asUser(owner))
      .send({ name: 'Khác' })
      .expect(409);
    list = (
      await http()
        .patch(`${categories}/${marketing.id}`)
        .set(asUser(owner))
        .send({ name: 'Quảng cáo' })
        .expect(200)
    ).body.data;
    const ids = list.map((c) => c.id);
    list = (
      await http()
        .post(`${categories}/reorder`)
        .set(asUser(owner))
        .send({
          ids: [marketing.id, ...ids.filter((id) => id !== marketing.id)],
        })
        .expect(201)
    ).body.data;
    expect(list[0]).toMatchObject({ id: marketing.id, name: 'Quảng cáo' });
    await http()
      .post(`${categories}/reorder`)
      .set(asUser(owner))
      .send({ ids: ids.slice(1) })
      .expect(400);

    // Used: cannot be deleted, can be archived; archived is refused for new expenses but kept on edits.
    const expense = (
      await http()
        .post(expenses)
        .set(asUser(accountant))
        .send({
          spentOn: '2026-12-01',
          categoryId: marketing.id,
          description: 'Quảng cáo Facebook',
          amount: 5_000_000,
        })
        .expect(201)
    ).body.data;
    await http()
      .delete(`${categories}/${marketing.id}`)
      .set(asUser(owner))
      .expect(409);
    list = (
      await http()
        .patch(`${categories}/${marketing.id}`)
        .set(asUser(owner))
        .send({ archived: true })
        .expect(200)
    ).body.data;
    expect(list[0]).toMatchObject({ archived: true, usageCount: 1 });
    await http()
      .post(expenses)
      .set(asUser(owner))
      .send({
        spentOn: '2026-12-02',
        categoryId: marketing.id,
        description: 'x',
        amount: 1,
      })
      .expect(400);
    await http()
      .patch(`${expenses}/${expense.id}`)
      .set(asUser(owner))
      .send({ categoryId: marketing.id, amount: 6_000_000 })
      .expect(200);

    const overview = (
      await http()
        .get(`${API_PREFIX}/organizations/${org.slug}/finance/overview`)
        .set(asUser(owner))
        .expect(200)
    ).body.data;
    expect(overview.byCategory).toEqual([
      { categoryId: marketing.id, name: 'Quảng cáo', total: 6_000_000 },
    ]);

    // Unused: deleted outright. The last active category cannot go.
    const travel = list.find((c) => c.name === 'Đi lại, công tác')!;
    list = (
      await http()
        .delete(`${categories}/${travel.id}`)
        .set(asUser(owner))
        .expect(200)
    ).body.data;
    expect(list.some((c) => c.id === travel.id)).toBe(false);
    const active = list.filter((c) => !c.archived);
    for (const c of active.slice(1)) {
      await http()
        .patch(`${categories}/${c.id}`)
        .set(asUser(owner))
        .send({ archived: true })
        .expect(200);
    }
    await http()
      .patch(`${categories}/${active[0]!.id}`)
      .set(asUser(owner))
      .send({ archived: true })
      .expect(400);

    // Another organization's category is not usable here.
    const other = await registerUser('Category Other');
    const otherOrg = await createOrg(other.accessToken, 'Category Other Org');
    const foreign = await financeCategoryIds(other.accessToken, otherOrg.slug);
    await http()
      .post(expenses)
      .set(asUser(owner))
      .send({
        spentOn: '2026-12-02',
        categoryId: foreign.OTHER,
        description: 'x',
        amount: 1,
      })
      .expect(400);
    await http()
      .patch(`${categories}/${foreign.OTHER}`)
      .set(asUser(owner))
      .send({ name: 'Hack' })
      .expect(404);

    // Deleting the organization cascades through expenses and categories alike.
    await http()
      .delete(`${API_PREFIX}/organizations/${org.slug}`)
      .set(asUser(owner))
      .send({ password: 'Password123' })
      .expect(204);
  });
});
