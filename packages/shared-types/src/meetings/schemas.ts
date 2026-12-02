import { z } from 'zod';
import { TASK_STATUSES } from '../common/enums';

export const MEETING_STATUSES = ['SCHEDULED', 'DONE', 'CANCELLED'] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const MEETING_RESPONSES = ['PENDING', 'ACCEPTED', 'DECLINED'] as const;
export type MeetingResponse = (typeof MEETING_RESPONSES)[number];

/** Longest a single meeting may run; anything longer is almost certainly a typo in the end time. */
export const MEETING_MAX_HOURS = 24;
/** Extra weekly occurrences a series may get at creation. */
export const MEETING_MAX_REPEAT_WEEKS = 52;

/**
 * Which occurrences of a weekly series a change applies to, as in Google Calendar: only this one, this one and
 * the later ones (which then become a series of their own), or every occurrence of the series.
 */
export const MEETING_SERIES_SCOPES = ['this', 'following', 'all'] as const;
export type MeetingSeriesScope = (typeof MEETING_SERIES_SCOPES)[number];

const optionalUrl = z
  .string()
  .max(1000)
  .url('Đường dẫn họp trực tuyến không hợp lệ')
  .refine((v) => /^https?:\/\//i.test(v), 'Đường dẫn phải bắt đầu bằng http:// hoặc https://');

function endsAfterStart(v: { startAt?: string; endAt?: string }) {
  if (!v.startAt || !v.endAt) return true;
  return new Date(v.endAt).getTime() > new Date(v.startAt).getTime();
}
function notTooLong(v: { startAt?: string; endAt?: string }) {
  if (!v.startAt || !v.endAt) return true;
  return new Date(v.endAt).getTime() - new Date(v.startAt).getTime() <= MEETING_MAX_HOURS * 3_600_000;
}

export const createMeetingSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
    /** Omitted = an organization-wide meeting. */
    projectKey: z.string().max(20).optional(),
    location: z.string().trim().max(300).optional(),
    onlineUrl: optionalUrl.optional(),
    agenda: z.string().max(20_000).optional(),
    /** Invitees besides the organizer, who is always an attendee. */
    attendeeIds: z.array(z.string()).max(200).optional(),
    /** Extra weekly occurrences after this one (0 = a one-off meeting). */
    repeatWeeks: z.number().int().min(0).max(MEETING_MAX_REPEAT_WEEKS).optional(),
  })
  .refine(endsAfterStart, { message: 'Giờ kết thúc phải sau giờ bắt đầu', path: ['endAt'] })
  .refine(notTooLong, { message: `Một cuộc họp không quá ${MEETING_MAX_HOURS} giờ`, path: ['endAt'] });
export type CreateMeetingInput = z.infer<typeof createMeetingSchema>;

export const updateMeetingSchema = z
  .object({
    title: z.string().trim().min(1).max(300).optional(),
    startAt: z.string().datetime().optional(),
    endAt: z.string().datetime().optional(),
    location: z.string().trim().max(300).nullable().optional(),
    onlineUrl: optionalUrl.nullable().optional(),
    agenda: z.string().max(20_000).nullable().optional(),
    minutes: z.string().max(50_000).nullable().optional(),
    status: z.enum(MEETING_STATUSES).optional(),
    /** Replaces the invitee list when present; the organizer always stays. */
    attendeeIds: z.array(z.string()).max(200).optional(),
    /**
     * For a meeting in a series: which occurrences get the change (default "this"). Other occurrences only take
     * the fields that actually changed here — a time change moves them by the same amount. Minutes and status
     * always stay with this meeting, and occurrences already marked as held are left alone.
     */
    scope: z.enum(MEETING_SERIES_SCOPES).optional(),
    /**
     * Weekly occurrences after this one (0 = none). Turns a one-off meeting into a series, or — with scope
     * "following" — sets how many occurrences the series has from here on (adding or removing at its end).
     */
    repeatWeeks: z.number().int().min(0).max(MEETING_MAX_REPEAT_WEEKS).optional(),
  })
  .refine(endsAfterStart, { message: 'Giờ kết thúc phải sau giờ bắt đầu', path: ['endAt'] })
  .refine(notTooLong, { message: `Một cuộc họp không quá ${MEETING_MAX_HOURS} giờ`, path: ['endAt'] });
export type UpdateMeetingInput = z.infer<typeof updateMeetingSchema>;

export const respondMeetingSchema = z.object({
  response: z.enum(['ACCEPTED', 'DECLINED']),
});
export type RespondMeetingInput = z.infer<typeof respondMeetingSchema>;

export const listMeetingsQuerySchema = z.object({
  /** Meetings that end at or after this instant. */
  from: z.string().datetime().optional(),
  /** Meetings that start before this instant. */
  to: z.string().datetime().optional(),
  projectKey: z.string().max(20).optional(),
  /** Only meetings I organize or am invited to. */
  mine: z.enum(['true', 'false']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
});
export type ListMeetingsQuery = z.infer<typeof listMeetingsQuerySchema>;

export const deleteMeetingQuerySchema = z.object({
  /** "following" also deletes the later occurrences of the same weekly series; "all" the whole series. */
  scope: z.enum(MEETING_SERIES_SCOPES).optional(),
});

const meetingPersonSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  avatarUrl: z.string().nullable(),
});

export const meetingAttendeeSchema = z.object({
  userId: z.string(),
  fullName: z.string(),
  avatarUrl: z.string().nullable(),
  response: z.enum(MEETING_RESPONSES),
});
export type MeetingAttendeeDto = z.infer<typeof meetingAttendeeSchema>;

export const meetingSchema = z.object({
  id: z.string(),
  project: z.object({ id: z.string(), key: z.string(), name: z.string() }).nullable(),
  seriesId: z.string().nullable(),
  title: z.string(),
  startAt: z.string(),
  endAt: z.string(),
  location: z.string().nullable(),
  onlineUrl: z.string().nullable(),
  agenda: z.string().nullable(),
  minutes: z.string().nullable(),
  status: z.enum(MEETING_STATUSES),
  organizer: meetingPersonSchema,
  attendees: z.array(meetingAttendeeSchema),
  actionTaskCount: z.number(),
  /** Whether the caller may edit this meeting (organizer, attendee with an editing role, or a manager). */
  canEdit: z.boolean(),
  /** Whether the caller may delete it (organizer or a manager). */
  canDelete: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MeetingDto = z.infer<typeof meetingSchema>;

export const meetingActionTaskSchema = z.object({
  id: z.string(),
  humanKey: z.string(),
  title: z.string(),
  status: z.enum(TASK_STATUSES),
  dueDate: z.string().nullable(),
  assignee: meetingPersonSchema.nullable(),
});
export type MeetingActionTaskDto = z.infer<typeof meetingActionTaskSchema>;

export const meetingDetailSchema = meetingSchema.extend({
  actionTasks: z.array(meetingActionTaskSchema),
  /** Later occurrences of the same series (for "delete this and following"). */
  followingCount: z.number(),
  /** Where this meeting sits in its weekly series (1-based), or null for a one-off meeting. */
  series: z.object({ index: z.number(), total: z.number() }).nullable(),
});
export type MeetingDetailDto = z.infer<typeof meetingDetailSchema>;
