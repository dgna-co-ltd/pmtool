/**
 * Monthly recurrence on "YYYY-MM-DD" date keys. The due day is the start date's day of month, moved to the
 * month's last day when the month is shorter (start 31 Jan → 28/29 Feb, 31 Mar, 30 Apr …).
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** The occurrence in the month `monthIndex` months after January of `year` (any integer, rolls over years). */
export function occurrenceIn(
  startKey: string,
  year: number,
  monthIndex: number,
): string {
  const day = Number(startKey.slice(8, 10));
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const y = first.getUTCFullYear();
  const m = first.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${y}-${pad(m + 1)}-${pad(Math.min(day, last))}`;
}

const ym = (key: string) =>
  [Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1] as const;

/** The occurrence in the month after the one `key` falls in. */
export function followingOccurrence(startKey: string, key: string): string {
  const [y, m] = ym(key);
  return occurrenceIn(startKey, y, m + 1);
}

/** The first occurrence on or after `dayKey` (never before the start date itself). */
export function firstOnOrAfter(startKey: string, dayKey: string): string {
  if (dayKey <= startKey) return startKey;
  const [y, m] = ym(dayKey);
  const inMonth = occurrenceIn(startKey, y, m);
  return inMonth >= dayKey ? inMonth : occurrenceIn(startKey, y, m + 1);
}

/**
 * Occurrences due by `todayKey`, starting at `nextKey` and not past `endKey`, plus the next one still to come.
 * Capped so a rule started decades ago cannot write an unbounded batch in one go (the rest follow next run).
 */
export function dueOccurrences(
  startKey: string,
  nextKey: string,
  todayKey: string,
  endKey: string | null,
  cap = 240,
): { due: string[]; next: string } {
  const due: string[] = [];
  let next = nextKey;
  while (
    next <= todayKey &&
    (endKey === null || next <= endKey) &&
    due.length < cap
  ) {
    due.push(next);
    next = followingOccurrence(startKey, next);
  }
  return { due, next };
}
