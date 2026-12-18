import { BadRequestException, ConflictException } from '@nestjs/common';
import { Program } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { canManageProgram, ProgramsService, rollup } from './programs.service';

const NOW = new Date('2026-12-04T12:00:00Z');
const day = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000);

function project(over: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    key: 'ALPHA',
    name: 'Alpha',
    status: 'ACTIVE' as const,
    priority: 'MEDIUM' as const,
    isPrivate: false,
    startDate: null as Date | null,
    targetEndDate: null as Date | null,
    programId: 'prog1',
    ...over,
  };
}

function program(over: Partial<Program> = {}): Program {
  return {
    id: 'prog1',
    organizationId: 'org1',
    key: 'CDS',
    name: 'Chuyển đổi số',
    description: null,
    status: 'ACTIVE',
    priority: 'MEDIUM',
    managerId: null,
    startDate: null,
    targetEndDate: null,
    createdById: 'u1',
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

describe('rollup', () => {
  it('adds up tasks, risks and dates of the projects and flags late ones', () => {
    const projects = [
      project({ id: 'a', startDate: day(-30), targetEndDate: day(-1) }),
      project({
        id: 'b',
        status: 'COMPLETED',
        startDate: day(-60),
        targetEndDate: day(-5),
      }),
      project({ id: 'c', status: 'PLANNING', targetEndDate: day(40) }),
    ];
    const stats = new Map([
      ['a', { total: 10, done: 4, overdue: 2, risks: 1, issues: 1 }],
      ['b', { total: 6, done: 6, overdue: 0, risks: 0, issues: 0 }],
    ]);
    const r = rollup(projects, stats, NOW);
    expect(r).toMatchObject({
      projectCount: 3,
      totalTasks: 16,
      doneTasks: 10,
      completionPercent: 63,
      overdueTasks: 2,
      openRisks: 1,
      openIssues: 1,
      // b is past its date but completed, so only a is late.
      lateProjects: 1,
      earliestStart: day(-60).toISOString(),
      latestEnd: day(40).toISOString(),
    });
    expect(r.projectCounts).toMatchObject({
      ACTIVE: 1,
      COMPLETED: 1,
      PLANNING: 1,
      ON_HOLD: 0,
    });
  });

  it('is empty for a program without projects', () => {
    expect(rollup([], new Map(), NOW)).toMatchObject({
      projectCount: 0,
      completionPercent: 0,
      earliestStart: null,
      latestEnd: null,
    });
  });
});

describe('canManageProgram', () => {
  it('lets owners, admins, PMs and the program manager edit', () => {
    expect(canManageProgram(program(), { id: 'x', role: 'PM' })).toBe(true);
    expect(canManageProgram(program(), { id: 'x', role: 'MEMBER' })).toBe(
      false,
    );
    expect(
      canManageProgram(program({ managerId: 'x' }), {
        id: 'x',
        role: 'MEMBER',
      }),
    ).toBe(true);
  });
});

describe('ProgramsService', () => {
  let db: {
    program: Record<string, ReturnType<typeof vi.fn>>;
    project: Record<string, ReturnType<typeof vi.fn>>;
    membership: Record<string, ReturnType<typeof vi.fn>>;
    task: Record<string, ReturnType<typeof vi.fn>>;
    riskIssue: Record<string, ReturnType<typeof vi.fn>>;
    $transaction: ReturnType<typeof vi.fn>;
  };
  let service: ProgramsService;
  const owner = { id: 'u1', role: 'OWNER' as const };
  const member = { id: 'u2', role: 'MEMBER' as const };

  beforeEach(() => {
    db = {
      program: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue(program()),
        update: vi.fn().mockResolvedValue(program()),
      },
      project: {
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      membership: { findFirst: vi.fn().mockResolvedValue({ id: 'm' }) },
      task: { groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn() },
      riskIssue: { groupBy: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(),
    };
    db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) =>
      fn(db),
    );
    service = new ProgramsService({ db } as unknown as PrismaService);
  });

  it('rejects a duplicate code', async () => {
    db.program.findUnique.mockResolvedValue(program());
    await expect(
      service.create('org1', owner, { key: 'CDS', name: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects an end date before the start', async () => {
    await expect(
      service.create('org1', owner, {
        key: 'CDS',
        name: 'x',
        startDate: day(5).toISOString(),
        targetEndDate: day(1).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a manager from outside the organization', async () => {
    db.membership.findFirst.mockResolvedValue(null);
    await expect(
      service.create('org1', owner, { key: 'CDS', name: 'x', managerId: 'z' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates the program and puts the chosen projects in it', async () => {
    db.project.findMany.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]);
    await service.create('org1', owner, {
      key: 'CDS',
      name: 'Chuyển đổi số',
      projectIds: ['p1', 'p2', 'p1'],
    });
    expect(db.project.updateMany).toHaveBeenCalledWith({
      where: { organizationId: 'org1', id: { in: ['p1', 'p2'] } },
      data: { programId: 'prog1' },
    });
  });

  it("won't add a private project the person can't see", async () => {
    // It exists, but it is private and this member is not in it.
    db.project.findMany.mockResolvedValue([{ id: 'secret' }]);
    await expect(
      service.addProject('org1', program(), 'secret', member),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.project.update).not.toHaveBeenCalled();
  });

  it('removing a project that is not in the program fails', async () => {
    db.project.findMany.mockResolvedValue([{ id: 'p9' }]);
    db.project.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.removeProject('org1', program(), 'p9', owner),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists programs with the roll-up of only their visible projects', async () => {
    db.program.findMany.mockResolvedValue([
      { ...program(), manager: null },
      { ...program({ id: 'prog2', key: 'ERP' }), manager: null },
    ]);
    db.project.findMany.mockImplementation(
      (args: { where: { isPrivate?: boolean } }) =>
        Promise.resolve(
          args.where.isPrivate
            ? [{ id: 'hidden' }]
            : [
                project({ id: 'p1' }),
                project({ id: 'p2', programId: 'prog2' }),
              ],
        ),
    );
    db.task.groupBy
      .mockResolvedValueOnce([
        { projectId: 'p1', status: 'DONE', _count: 3 },
        { projectId: 'p1', status: 'TODO', _count: 1 },
      ])
      .mockResolvedValueOnce([]);
    const list = await service.list('org1', member);
    // The visibility filter is applied to the project query.
    expect(db.project.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { notIn: ['hidden'] } }),
      }),
    );
    expect(list[0]?.rollup).toMatchObject({
      projectCount: 1,
      completionPercent: 75,
    });
    expect(list[1]?.rollup.projectCount).toBe(1);
    expect(list[0]?.canManage).toBe(false);
  });
});
