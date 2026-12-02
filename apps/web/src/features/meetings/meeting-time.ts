import type { MeetingDto } from '@pmtool/shared-types';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local "YYYY-MM-DD" of an instant (the viewer's timezone, unlike task due dates). */
export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local "HH:mm" of an instant. */
export function localTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A local date ("YYYY-MM-DD") and time ("HH:mm") back to an ISO instant. */
export function localToIso(date: string, time: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y!, m! - 1, d!, hh!, mm!).toISOString();
}

export function startOfLocalDay(d: Date = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** The next whole hour from now — a sensible default start for a new meeting. */
export function nextWholeHour(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}

/** Whether two [start, end) ranges overlap. */
export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function icsStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

type CalendarMeeting = Pick<MeetingDto, 'id' | 'title' | 'startAt' | 'endAt' | 'location' | 'onlineUrl' | 'agenda'>;

function describe(m: CalendarMeeting, pageUrl?: string): string {
  return [m.onlineUrl ? `Link họp: ${m.onlineUrl}` : '', m.agenda ?? '', pageUrl ? `Chi tiết: ${pageUrl}` : '']
    .filter(Boolean)
    .join('\n\n');
}

/** An iCalendar file with one event, for Outlook/Apple Calendar/Google import. */
export function buildIcs(m: CalendarMeeting, pageUrl?: string): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PMTool//Meetings//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${m.id}@pmtool`,
    `DTSTAMP:${icsStamp(new Date().toISOString())}`,
    `DTSTART:${icsStamp(m.startAt)}`,
    `DTEND:${icsStamp(m.endAt)}`,
    `SUMMARY:${icsEscape(m.title)}`,
    ...(m.location || m.onlineUrl ? [`LOCATION:${icsEscape(m.location || m.onlineUrl || '')}`] : []),
    ...(pageUrl ? [`URL:${pageUrl}`] : []),
    `DESCRIPTION:${icsEscape(describe(m, pageUrl))}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

export function downloadIcs(m: CalendarMeeting, pageUrl?: string): void {
  const blob = new Blob([buildIcs(m, pageUrl)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${m.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60) || 'cuoc-hop'}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Opens Google Calendar's "new event" form prefilled with this meeting. */
export function googleCalendarUrl(m: CalendarMeeting, pageUrl?: string): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: m.title,
    dates: `${icsStamp(m.startAt)}/${icsStamp(m.endAt)}`,
    details: describe(m, pageUrl),
  });
  if (m.location || m.onlineUrl) params.set('location', m.location || m.onlineUrl || '');
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes());
}

/** Local midnight of the Monday that starts the week containing `d` (weeks start on Monday, as in Vietnam). */
export function startOfWeek(d: Date): Date {
  const day = startOfLocalDay(d);
  const offset = (day.getDay() + 6) % 7; // Monday = 0 … Sunday = 6
  return addDays(day, -offset);
}

/** The 42 days (6 full weeks, Monday first) a month grid shows for the month containing `d`. */
export function monthGridDays(d: Date): Date[] {
  const first = startOfWeek(new Date(d.getFullYear(), d.getMonth(), 1));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

/** "YYYY-MM-DD" (local) back to local midnight; null when malformed. */
export function parseDateKey(key: string | null | undefined): Date | null {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const [y, m, day] = key.split('-').map(Number);
  const d = new Date(y!, m! - 1, day!);
  return Number.isNaN(d.getTime()) || localDateKey(d) !== key ? null : d;
}

export interface DayLayout<T> {
  item: T;
  /** 0-based column within its group of overlapping meetings. */
  column: number;
  /** How many columns that group needs. */
  columns: number;
}

/**
 * Side-by-side columns for one day's meetings in a time grid: meetings that overlap (directly or through
 * a chain) form a group, and each takes the first column free at its start.
 */
export function layoutDay<T extends { startAt: string; endAt: string }>(items: T[]): DayLayout<T>[] {
  const sorted = [...items].sort(
    (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime() || new Date(b.endAt).getTime() - new Date(a.endAt).getTime(),
  );
  const out: DayLayout<T>[] = [];
  let group: DayLayout<T>[] = [];
  let columnEnds: number[] = [];
  let groupEnd = -Infinity;
  const closeGroup = () => {
    for (const g of group) g.columns = columnEnds.length;
    out.push(...group);
    group = [];
    columnEnds = [];
  };
  for (const item of sorted) {
    const start = new Date(item.startAt).getTime();
    const end = new Date(item.endAt).getTime();
    if (start >= groupEnd) {
      closeGroup();
      groupEnd = -Infinity;
    }
    let column = columnEnds.findIndex((e) => e <= start);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(end);
    } else columnEnds[column] = end;
    group.push({ item, column, columns: 0 });
    groupEnd = Math.max(groupEnd, end);
  }
  closeGroup();
  return out;
}
