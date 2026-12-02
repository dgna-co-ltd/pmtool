// Same fixed Asia/Ho_Chi_Minh (UTC+7) assumption as daily-digest.util.ts: there is no per-user timezone yet.
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** "HH:mm dd/MM" in Vietnam time, e.g. "09:30 02/12". */
export function vnMeetingTime(at: Date): string {
  const v = new Date(at.getTime() + VN_OFFSET_MS).toISOString();
  return `${v.slice(11, 16)} ${v.slice(8, 10)}/${v.slice(5, 7)}`;
}

/** How far ahead of its start a meeting reminder goes out. */
export const MEETING_REMINDER_LEAD_MS = 15 * 60 * 1000;
