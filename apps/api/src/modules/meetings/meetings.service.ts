import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { OrgRole, Prisma, Project } from '@prisma/client';
import {
  CreateMeetingInput,
  EDITOR_ROLES,
  ListMeetingsQuery,
  MANAGER_ROLES,
  MeetingActionTaskDto,
  MeetingDetailDto,
  MeetingDto,
  RespondMeetingInput,
  UpdateMeetingInput,
} from '@pmtool/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { assertOrgMembers } from '../../common/guards/org-members.util';
import {
  hiddenProjectIds,
  seesAllProjects,
} from '../../common/project-visibility';
import { NotificationsService } from '../notifications/notifications.service';
import { TelegramNotificationsService } from '../telegram/telegram-notifications.service';
import {
  MEETING_INCLUDE,
  MeetingPermissions,
  MeetingRow,
  PERSON_SELECT,
  toMeetingDetailDto,
  toMeetingDto,
} from './meeting.mapper';

export interface MeetingCaller {
  userId: string;
  orgRole: OrgRole;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LIST_LIMIT = 300;

/** Who may do what to one meeting, given the caller's effective role where the meeting lives. */
export function meetingPermissions(
  m: Pick<MeetingRow, 'organizerId' | 'attendees'>,
  userId: string,
  role: OrgRole,
): MeetingPermissions {
  const manager = MANAGER_ROLES.includes(role);
  const editor = EDITOR_ROLES.includes(role);
  const isOrganizer = m.organizerId === userId;
  const isAttendee = m.attendees.some((a) => a.userId === userId);
  return {
    canEdit: manager || (editor && (isOrganizer || isAttendee)),
    canDelete: manager || (editor && isOrganizer),
  };
}

/**
 * Meetings of an organization, each optionally about one project. Visibility follows the project:
 * a meeting of a private project exists only for the people who can see that project.
 */
@Injectable()
export class MeetingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly telegram: TelegramNotificationsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async list(
    organizationId: string,
    caller: MeetingCaller,
    q: ListMeetingsQuery,
  ): Promise<MeetingDto[]> {
    const and: Prisma.MeetingWhereInput[] = [{ organizationId }];
    if (q.projectKey) {
      const project = await this.visibleProject(
        organizationId,
        caller,
        q.projectKey,
      );
      and.push({ projectId: project.id });
    } else {
      const hidden = await hiddenProjectIds(
        this.prisma,
        organizationId,
        caller.userId,
        caller.orgRole,
      );
      if (hidden.length > 0) {
        and.push({
          OR: [{ projectId: null }, { projectId: { notIn: hidden } }],
        });
      }
    }
    if (q.from) and.push({ endAt: { gte: new Date(q.from) } });
    if (q.to) and.push({ startAt: { lt: new Date(q.to) } });
    if (q.mine === 'true') {
      and.push({
        OR: [
          { organizerId: caller.userId },
          { attendees: { some: { userId: caller.userId } } },
        ],
      });
    }

    const rows = await this.prisma.db.meeting.findMany({
      where: { AND: and },
      include: MEETING_INCLUDE,
      orderBy: { startAt: q.order ?? 'asc' },
      take: LIST_LIMIT,
    });
    const roleOf = await this.roleResolver(
      caller,
      rows.map((r) => r.projectId),
    );
    return rows.map((r) =>
      toMeetingDto(
        r,
        meetingPermissions(r, caller.userId, roleOf(r.projectId)),
      ),
    );
  }

  async get(
    organizationId: string,
    caller: MeetingCaller,
    meetingId: string,
  ): Promise<MeetingDetailDto> {
    const m = await this.findVisibleOrThrow(organizationId, caller, meetingId);
    const roleOf = await this.roleResolver(caller, [m.projectId]);
    const [tasks, followingCount] = await Promise.all([
      this.prisma.db.task.findMany({
        where: { organizationId, meetingId },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          humanKey: true,
          title: true,
          status: true,
          dueDate: true,
          assignees: {
            where: { role: 'PRIMARY' },
            select: { user: { select: PERSON_SELECT } },
          },
        },
      }),
      m.seriesId
        ? this.prisma.db.meeting.count({
            where: {
              organizationId,
              seriesId: m.seriesId,
              startAt: { gt: m.startAt },
            },
          })
        : Promise.resolve(0),
    ]);
    const actionTasks: MeetingActionTaskDto[] = tasks.map((t) => ({
      id: t.id,
      humanKey: t.humanKey,
      title: t.title,
      status: t.status,
      dueDate: t.dueDate ? t.dueDate.toISOString() : null,
      assignee: t.assignees[0]?.user ?? null,
    }));
    return toMeetingDetailDto(
      m,
      meetingPermissions(m, caller.userId, roleOf(m.projectId)),
      actionTasks,
      followingCount,
    );
  }

  async create(
    organizationId: string,
    caller: MeetingCaller,
    input: CreateMeetingInput,
  ): Promise<MeetingDetailDto> {
    const project = input.projectKey
      ? await this.visibleProject(organizationId, caller, input.projectKey)
      : null;
    const roleOf = await this.roleResolver(caller, [project?.id ?? null]);
    if (!EDITOR_ROLES.includes(roleOf(project?.id ?? null))) {
      throw new ForbiddenException(
        project
          ? 'Bạn không có quyền tạo cuộc họp trong dự án này'
          : 'Bạn không có quyền tạo cuộc họp',
      );
    }

    const invitees = unique(input.attendeeIds ?? []).filter(
      (id) => id !== caller.userId,
    );
    await assertOrgMembers(this.prisma, organizationId, invitees);
    await this.assertCanSeeProject(organizationId, project, invitees);

    const start = new Date(input.startAt);
    const end = new Date(input.endAt);
    const occurrences = (input.repeatWeeks ?? 0) + 1;
    const seriesId = occurrences > 1 ? randomUUID() : null;

    const ids = await this.prisma.db.$transaction(async (tx) => {
      const created: string[] = [];
      for (let i = 0; i < occurrences; i++) {
        const row = await tx.meeting.create({
          data: {
            organizationId,
            projectId: project?.id ?? null,
            seriesId,
            title: input.title,
            startAt: new Date(start.getTime() + i * WEEK_MS),
            endAt: new Date(end.getTime() + i * WEEK_MS),
            location: input.location || null,
            onlineUrl: input.onlineUrl || null,
            agenda: input.agenda || null,
            organizerId: caller.userId,
            attendees: {
              createMany: {
                data: [
                  {
                    organizationId,
                    userId: caller.userId,
                    response: 'ACCEPTED' as const,
                  },
                  ...invitees.map((userId) => ({ organizationId, userId })),
                ],
              },
            },
          },
          select: { id: true },
        });
        created.push(row.id);
      }
      return created;
    });

    const first = { id: ids[0]!, title: input.title, startAt: start };
    await this.notifyPeople(
      organizationId,
      first,
      project,
      invitees,
      caller.userId,
      'invited',
      occurrences > 1 ? `hàng tuần, ${occurrences} buổi` : undefined,
    );
    return this.get(organizationId, caller, first.id);
  }

  async update(
    organizationId: string,
    caller: MeetingCaller,
    meetingId: string,
    input: UpdateMeetingInput,
  ): Promise<MeetingDetailDto> {
    const m = await this.findVisibleOrThrow(organizationId, caller, meetingId);
    const roleOf = await this.roleResolver(caller, [m.projectId]);
    if (!meetingPermissions(m, caller.userId, roleOf(m.projectId)).canEdit) {
      throw new ForbiddenException('Bạn không có quyền sửa cuộc họp này');
    }

    const startAt = input.startAt ? new Date(input.startAt) : m.startAt;
    const endAt = input.endAt ? new Date(input.endAt) : m.endAt;
    if (endAt.getTime() <= startAt.getTime()) {
      throw new BadRequestException('Giờ kết thúc phải sau giờ bắt đầu');
    }
    const moved =
      startAt.getTime() !== m.startAt.getTime() ||
      endAt.getTime() !== m.endAt.getTime();

    const before = new Set(m.attendees.map((a) => a.userId));
    let added: string[] = [];
    let removed: string[] = [];
    if (input.attendeeIds) {
      const wanted = new Set(unique(input.attendeeIds));
      wanted.add(m.organizerId);
      added = [...wanted].filter((id) => !before.has(id));
      removed = [...before].filter((id) => !wanted.has(id));
      await assertOrgMembers(this.prisma, organizationId, added);
      await this.assertCanSeeProject(organizationId, m.project, added);
    }

    await this.prisma.db.$transaction(async (tx) => {
      await tx.meeting.update({
        where: { id: meetingId },
        data: {
          title: input.title,
          startAt: input.startAt ? startAt : undefined,
          endAt: input.endAt ? endAt : undefined,
          location: emptyToNull(input.location),
          onlineUrl: emptyToNull(input.onlineUrl),
          agenda: emptyToNull(input.agenda),
          minutes: emptyToNull(input.minutes),
          status: input.status,
          // A meeting that moved earns a fresh reminder for its new time.
          reminderSentAt: moved ? null : undefined,
        },
      });
      if (removed.length > 0) {
        await tx.meetingAttendee.deleteMany({
          where: { meetingId, userId: { in: removed } },
        });
      }
      if (added.length > 0) {
        await tx.meetingAttendee.createMany({
          data: added.map((userId) => ({ organizationId, meetingId, userId })),
          skipDuplicates: true,
        });
      }
    });

    const title = input.title ?? m.title;
    const stillInvited = [...before].filter((id) => !removed.includes(id));
    const ref = { id: m.id, title, startAt };
    if (added.length > 0) {
      await this.notifyPeople(
        organizationId,
        ref,
        m.project,
        added,
        caller.userId,
        'invited',
      );
    }
    const cancelledNow =
      input.status === 'CANCELLED' && m.status !== 'CANCELLED';
    if (cancelledNow && startAt.getTime() > Date.now()) {
      await this.notifyPeople(
        organizationId,
        ref,
        m.project,
        stillInvited,
        caller.userId,
        'cancelled',
      );
    } else if (moved && m.status === 'SCHEDULED' && !cancelledNow) {
      await this.notifyPeople(
        organizationId,
        ref,
        m.project,
        stillInvited,
        caller.userId,
        'rescheduled',
      );
    }
    return this.get(organizationId, caller, meetingId);
  }

  async respond(
    organizationId: string,
    caller: MeetingCaller,
    meetingId: string,
    input: RespondMeetingInput,
  ): Promise<MeetingDetailDto> {
    const m = await this.findVisibleOrThrow(organizationId, caller, meetingId);
    if (!m.attendees.some((a) => a.userId === caller.userId)) {
      throw new ForbiddenException('Bạn không có trong danh sách mời họp');
    }
    await this.prisma.db.meetingAttendee.update({
      where: { meetingId_userId: { meetingId, userId: caller.userId } },
      data: { response: input.response },
    });
    return this.get(organizationId, caller, meetingId);
  }

  async remove(
    organizationId: string,
    caller: MeetingCaller,
    meetingId: string,
    scope: 'this' | 'following' = 'this',
  ): Promise<{ deleted: number }> {
    const m = await this.findVisibleOrThrow(organizationId, caller, meetingId);
    const roleOf = await this.roleResolver(caller, [m.projectId]);
    if (!meetingPermissions(m, caller.userId, roleOf(m.projectId)).canDelete) {
      throw new ForbiddenException(
        'Chỉ người tổ chức hoặc quản lý mới xoá được cuộc họp',
      );
    }
    let deleted: number;
    if (scope === 'following' && m.seriesId) {
      const res = await this.prisma.db.meeting.deleteMany({
        where: {
          organizationId,
          seriesId: m.seriesId,
          startAt: { gte: m.startAt },
        },
      });
      deleted = res.count;
    } else {
      await this.prisma.db.meeting.delete({ where: { id: meetingId } });
      deleted = 1;
    }
    if (m.status === 'SCHEDULED' && m.startAt.getTime() > Date.now()) {
      await this.notifyPeople(
        organizationId,
        m,
        m.project,
        m.attendees.map((a) => a.userId),
        caller.userId,
        'cancelled',
        undefined,
        // The meeting row is gone: the in-app notification would link nowhere.
        false,
      );
    }
    return { deleted };
  }

  // ---------------------------------------------------------------------------

  private async findVisibleOrThrow(
    organizationId: string,
    caller: MeetingCaller,
    meetingId: string,
  ): Promise<MeetingRow> {
    const m = await this.prisma.db.meeting.findUnique({
      where: { id: meetingId },
      include: MEETING_INCLUDE,
    });
    if (!m || m.organizationId !== organizationId) {
      throw new NotFoundException('Không tìm thấy cuộc họp');
    }
    if (m.project?.isPrivate && !seesAllProjects(caller.orgRole)) {
      const member = await this.prisma.db.projectMember.findUnique({
        where: {
          projectId_userId: { projectId: m.project.id, userId: caller.userId },
        },
      });
      if (!member) throw new NotFoundException('Không tìm thấy cuộc họp');
    }
    return m;
  }

  private async visibleProject(
    organizationId: string,
    caller: MeetingCaller,
    projectKey: string,
  ): Promise<Project> {
    const project = await this.prisma.db.project.findUnique({
      where: { organizationId_key: { organizationId, key: projectKey } },
    });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    if (project.isPrivate && !seesAllProjects(caller.orgRole)) {
      const member = await this.prisma.db.projectMember.findUnique({
        where: {
          projectId_userId: { projectId: project.id, userId: caller.userId },
        },
      });
      if (!member) throw new NotFoundException('Không tìm thấy dự án');
    }
    return project;
  }

  /** The caller's effective role per project (a project override, else the org role) — one query for many. */
  private async roleResolver(
    caller: MeetingCaller,
    projectIds: (string | null)[],
  ): Promise<(projectId: string | null) => OrgRole> {
    const ids = unique(projectIds.filter((x): x is string => !!x));
    const overrides = ids.length
      ? await this.prisma.db.projectMember.findMany({
          where: { userId: caller.userId, projectId: { in: ids } },
          select: { projectId: true, role: true },
        })
      : [];
    const byProject = new Map(overrides.map((o) => [o.projectId, o.role]));
    return (projectId) =>
      (projectId ? byProject.get(projectId) : undefined) ?? caller.orgRole;
  }

  /** Invitees of a private project's meeting must be able to open that project. */
  private async assertCanSeeProject(
    organizationId: string,
    project: Pick<Project, 'id' | 'isPrivate'> | null,
    userIds: string[],
  ): Promise<void> {
    if (!project?.isPrivate || userIds.length === 0) return;
    const [memberships, projectMembers] = await Promise.all([
      this.prisma.db.membership.findMany({
        where: { organizationId, userId: { in: userIds } },
        select: { userId: true, role: true },
      }),
      this.prisma.db.projectMember.findMany({
        where: { projectId: project.id, userId: { in: userIds } },
        select: { userId: true },
      }),
    ]);
    const inProject = new Set(projectMembers.map((p) => p.userId));
    const blocked = memberships.filter(
      (m) => !seesAllProjects(m.role) && !inProject.has(m.userId),
    );
    if (blocked.length > 0) {
      throw new BadRequestException(
        'Có người được mời không phải thành viên của dự án riêng tư này',
      );
    }
  }

  private async notifyPeople(
    organizationId: string,
    meeting: { id: string; title: string; startAt: Date },
    project: Pick<Project, 'key'> | null,
    userIds: string[],
    actorId: string,
    kind: 'invited' | 'rescheduled' | 'cancelled',
    extra?: string,
    inApp = true,
  ): Promise<void> {
    const recipients = unique(userIds).filter((id) => id !== actorId);
    if (recipients.length === 0) return;
    if (inApp) {
      await this.notifications?.notify({
        organizationId,
        userIds: recipients,
        type:
          kind === 'invited'
            ? 'MEETING_INVITED'
            : kind === 'rescheduled'
              ? 'MEETING_RESCHEDULED'
              : 'MEETING_CANCELLED',
        actorId,
        entityKind: 'meeting',
        entityId: meeting.id,
        projectKey: project?.key ?? '',
        entityTitle: meeting.title,
        detail: extra ?? null,
      });
    }
    try {
      await this.telegram.notifyMeeting(meeting, recipients, kind, extra);
    } catch {
      // Telegram is best-effort; the meeting change itself already succeeded.
    }
  }
}

function unique<T>(xs: T[]): T[] {
  return Array.from(new Set(xs));
}

/** "" from a cleared form field means "remove it"; undefined means "leave it". */
function emptyToNull(v: string | null | undefined): string | null | undefined {
  if (v === undefined) return undefined;
  return v ? v : null;
}
