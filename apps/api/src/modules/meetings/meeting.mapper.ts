import { Prisma } from '@prisma/client';
import type {
  MeetingActionTaskDto,
  MeetingDetailDto,
  MeetingDto,
} from '@pmtool/shared-types';

export const PERSON_SELECT = {
  id: true,
  fullName: true,
  avatarUrl: true,
} as const;

export const MEETING_INCLUDE = {
  project: { select: { id: true, key: true, name: true, isPrivate: true } },
  organizer: { select: PERSON_SELECT },
  attendees: {
    include: { user: { select: PERSON_SELECT } },
    orderBy: { createdAt: 'asc' },
  },
  _count: { select: { actionTasks: true } },
} satisfies Prisma.MeetingInclude;

export type MeetingRow = Prisma.MeetingGetPayload<{
  include: typeof MEETING_INCLUDE;
}>;

export interface MeetingPermissions {
  canEdit: boolean;
  canDelete: boolean;
}

export function toMeetingDto(
  m: MeetingRow,
  perms: MeetingPermissions,
): MeetingDto {
  return {
    id: m.id,
    project: m.project
      ? { id: m.project.id, key: m.project.key, name: m.project.name }
      : null,
    seriesId: m.seriesId,
    title: m.title,
    startAt: m.startAt.toISOString(),
    endAt: m.endAt.toISOString(),
    location: m.location,
    onlineUrl: m.onlineUrl,
    agenda: m.agenda,
    minutes: m.minutes,
    status: m.status,
    organizer: m.organizer,
    attendees: m.attendees.map((a) => ({
      userId: a.userId,
      fullName: a.user.fullName,
      avatarUrl: a.user.avatarUrl,
      response: a.response,
    })),
    actionTaskCount: m._count.actionTasks,
    canEdit: perms.canEdit,
    canDelete: perms.canDelete,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

export function toMeetingDetailDto(
  m: MeetingRow,
  perms: MeetingPermissions,
  actionTasks: MeetingActionTaskDto[],
  followingCount: number,
  series: MeetingDetailDto['series'] = null,
): MeetingDetailDto {
  return { ...toMeetingDto(m, perms), actionTasks, followingCount, series };
}
