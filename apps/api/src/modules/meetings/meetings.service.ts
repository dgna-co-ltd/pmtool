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
  MeetingSeriesScope,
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
    const [tasks, seriesRows] = await Promise.all([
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
        ? this.prisma.db.meeting.findMany({
            where: { organizationId, seriesId: m.seriesId },
            select: { id: true, startAt: true },
            orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
          })
        : Promise.resolve([]),
    ]);
    const index = seriesRows.findIndex((r) => r.id === m.id);
    const followingCount = seriesRows.filter(
      (r) => r.startAt.getTime() > m.startAt.getTime(),
    ).length;
    const series =
      seriesRows.length > 1 && index >= 0
        ? { index: index + 1, total: seriesRows.length }
        : null;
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
      series,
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
    const scope: MeetingSeriesScope = m.seriesId
      ? (input.scope ?? 'this')
      : 'this';
    if (
      input.repeatWeeks !== undefined &&
      m.seriesId &&
      scope !== 'following'
    ) {
      throw new BadRequestException(
        'Đổi số buổi lặp lại chỉ áp dụng cho "Cuộc họp này và các cuộc họp sau"',
      );
    }

    const startAt = input.startAt ? new Date(input.startAt) : m.startAt;
    const endAt = input.endAt ? new Date(input.endAt) : m.endAt;
    if (endAt.getTime() <= startAt.getTime()) {
      throw new BadRequestException('Giờ kết thúc phải sau giờ bắt đầu');
    }
    const startShift = startAt.getTime() - m.startAt.getTime();
    const endShift = endAt.getTime() - m.endAt.getTime();
    const moved = startShift !== 0 || endShift !== 0;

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

    // The other occurrences only take what changed here, so their own exceptions survive (as in Google Calendar).
    const changed = {
      title: input.title !== undefined && input.title !== m.title,
      location:
        input.location !== undefined &&
        emptyToNull(input.location) !== m.location,
      onlineUrl:
        input.onlineUrl !== undefined &&
        emptyToNull(input.onlineUrl) !== m.onlineUrl,
      agenda:
        input.agenda !== undefined && emptyToNull(input.agenda) !== m.agenda,
    };

    const series =
      m.seriesId && scope !== 'this'
        ? await this.prisma.db.meeting.findMany({
            where: { organizationId, seriesId: m.seriesId },
            select: { id: true, startAt: true, endAt: true, status: true },
            orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
          })
        : [];
    // Held meetings are a record of what happened: a series-wide change leaves them alone.
    const others = series.filter(
      (r) =>
        r.id !== m.id &&
        r.status !== 'DONE' &&
        (scope === 'all' || r.startAt.getTime() > m.startAt.getTime()),
    );
    // "This and following" from the middle of a series splits it: these become a series of their own.
    const splitSeriesId =
      scope === 'following' &&
      series.some((r) => r.startAt.getTime() < m.startAt.getTime())
        ? randomUUID()
        : null;
    const newDuration = endAt.getTime() - startAt.getTime();

    const result = await this.prisma.db.$transaction(async (tx) => {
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
          seriesId: splitSeriesId ?? undefined,
          // A meeting that moved earns a fresh reminder for its new time.
          reminderSentAt: moved ? null : undefined,
        },
      });
      for (const r of others) {
        let s: Date | undefined;
        let e: Date | undefined;
        if (moved) {
          s = new Date(r.startAt.getTime() + startShift);
          e = new Date(r.endAt.getTime() + endShift);
          if (e.getTime() <= s.getTime())
            e = new Date(s.getTime() + newDuration);
        }
        await tx.meeting.update({
          where: { id: r.id },
          data: {
            title: changed.title ? input.title : undefined,
            location: changed.location
              ? emptyToNull(input.location)
              : undefined,
            onlineUrl: changed.onlineUrl
              ? emptyToNull(input.onlineUrl)
              : undefined,
            agenda: changed.agenda ? emptyToNull(input.agenda) : undefined,
            startAt: s,
            endAt: e,
            reminderSentAt: moved ? null : undefined,
            seriesId: splitSeriesId ?? undefined,
          },
        });
      }
      const touched = [meetingId, ...others.map((r) => r.id)];
      if (removed.length > 0) {
        await tx.meetingAttendee.deleteMany({
          where: { meetingId: { in: touched }, userId: { in: removed } },
        });
      }
      if (added.length > 0) {
        await tx.meetingAttendee.createMany({
          data: touched.flatMap((id) =>
            added.map((userId) => ({ organizationId, meetingId: id, userId })),
          ),
          skipDuplicates: true,
        });
      }

      // How many occurrences the series has from here on.
      let addedCount = 0;
      let removedCount = 0;
      let seriesTotal: number | null = null;
      if (input.repeatWeeks !== undefined) {
        const wanted = input.repeatWeeks + 1;
        let seriesId = splitSeriesId ?? m.seriesId;
        if (!seriesId && wanted > 1) {
          seriesId = randomUUID();
          await tx.meeting.update({
            where: { id: meetingId },
            data: { seriesId },
          });
        }
        if (seriesId) {
          const ahead = await tx.meeting.findMany({
            where: { organizationId, seriesId, startAt: { gte: startAt } },
            select: { id: true, startAt: true },
            orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
          });
          // This meeting first, whatever ties the sort had.
          const rows = [
            ...ahead.filter((r) => r.id === meetingId),
            ...ahead.filter((r) => r.id !== meetingId),
          ];
          if (rows.length > wanted) {
            const drop = rows.slice(wanted).map((r) => r.id);
            await tx.meeting.deleteMany({ where: { id: { in: drop } } });
            removedCount = drop.length;
          } else if (rows.length < wanted) {
            const self = await tx.meeting.findUniqueOrThrow({
              where: { id: meetingId },
              include: { attendees: { select: { userId: true } } },
            });
            const last = rows[rows.length - 1]!.startAt.getTime();
            for (let k = 1; k <= wanted - rows.length; k++) {
              const s = new Date(last + k * WEEK_MS);
              await tx.meeting.create({
                data: {
                  organizationId,
                  projectId: self.projectId,
                  seriesId,
                  title: self.title,
                  startAt: s,
                  endAt: new Date(s.getTime() + newDuration),
                  location: self.location,
                  onlineUrl: self.onlineUrl,
                  agenda: self.agenda,
                  organizerId: self.organizerId,
                  attendees: {
                    createMany: {
                      data: self.attendees.map((a) => ({
                        organizationId,
                        userId: a.userId,
                        response:
                          a.userId === self.organizerId
                            ? ('ACCEPTED' as const)
                            : ('PENDING' as const),
                      })),
                    },
                  },
                },
              });
              addedCount++;
            }
          }
          seriesTotal = wanted;
        }
      }
      // A "series" of one (after a split or after removing occurrences) is just a meeting.
      for (const sid of unique([m.seriesId, splitSeriesId])) {
        if (!sid) continue;
        const left = await tx.meeting.findMany({
          where: { organizationId, seriesId: sid },
          select: { id: true },
        });
        if (left.length === 1) {
          await tx.meeting.update({
            where: { id: left[0]!.id },
            data: { seriesId: null },
          });
        }
      }
      return { touched: touched.length, addedCount, removedCount, seriesTotal };
    });

    const title = input.title ?? m.title;
    const stillInvited = [...before].filter((id) => !removed.includes(id));
    const ref = { id: m.id, title, startAt };
    const span =
      result.touched > 1 ? `áp dụng cho ${result.touched} buổi` : undefined;
    if (added.length > 0) {
      await this.notifyPeople(
        organizationId,
        ref,
        m.project,
        added,
        caller.userId,
        'invited',
        result.touched > 1 ? `${result.touched} buổi` : undefined,
      );
    }
    const cancelledNow =
      input.status === 'CANCELLED' && m.status !== 'CANCELLED';
    const repeatNote =
      result.addedCount > 0 || result.removedCount > 0
        ? result.seriesTotal && result.seriesTotal > 1
          ? `lặp lại hàng tuần, ${result.seriesTotal} buổi từ buổi này`
          : 'không còn lặp lại'
        : undefined;
    if (cancelledNow && startAt.getTime() > Date.now()) {
      await this.notifyPeople(
        organizationId,
        ref,
        m.project,
        stillInvited,
        caller.userId,
        'cancelled',
      );
    } else if ((moved || repeatNote) && !cancelledNow) {
      if (m.status === 'SCHEDULED' || repeatNote) {
        await this.notifyPeople(
          organizationId,
          ref,
          m.project,
          stillInvited,
          caller.userId,
          'rescheduled',
          [moved ? span : undefined, repeatNote].filter(Boolean).join('; ') ||
            undefined,
        );
      }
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
    scope: MeetingSeriesScope = 'this',
  ): Promise<{ deleted: number }> {
    const m = await this.findVisibleOrThrow(organizationId, caller, meetingId);
    const roleOf = await this.roleResolver(caller, [m.projectId]);
    if (!meetingPermissions(m, caller.userId, roleOf(m.projectId)).canDelete) {
      throw new ForbiddenException(
        'Chỉ người tổ chức hoặc quản lý mới xoá được cuộc họp',
      );
    }
    let deleted: number;
    if (scope !== 'this' && m.seriesId) {
      const res = await this.prisma.db.meeting.deleteMany({
        where: {
          organizationId,
          seriesId: m.seriesId,
          ...(scope === 'following' ? { startAt: { gte: m.startAt } } : {}),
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
