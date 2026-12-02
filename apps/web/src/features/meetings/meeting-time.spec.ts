import { describe, expect, it } from 'vitest';
import {
  buildIcs,
  googleCalendarUrl,
  layoutDay,
  localDateKey,
  localTime,
  localToIso,
  monthGridDays,
  overlaps,
  parseDateKey,
  startOfWeek,
} from './meeting-time';

const meeting = {
  id: 'm1',
  title: 'Giao ban, tuần 1',
  startAt: '2026-12-02T02:00:00.000Z',
  endAt: '2026-12-02T03:00:00.000Z',
  location: 'Phòng 2',
  onlineUrl: 'https://meet.google.com/abc-defg-hij',
  agenda: 'Mục 1\nMục 2',
};

describe('meeting-time', () => {
  it('round-trips a local date and time', () => {
    const iso = localToIso('2026-12-02', '09:30');
    const d = new Date(iso);
    expect(localDateKey(d)).toBe('2026-12-02');
    expect(localTime(d)).toBe('09:30');
  });

  it('detects overlapping ranges but not back-to-back ones', () => {
    const at = (h: number) => new Date(2026, 11, 2, h);
    expect(overlaps(at(9), at(10), at(9), at(11))).toBe(true);
    expect(overlaps(at(9), at(10), at(10), at(11))).toBe(false);
  });

  it('builds an escaped single-event iCalendar file in UTC', () => {
    const ics = buildIcs(meeting, 'https://pm.example/vi/acme/meetings/m1');
    expect(ics).toContain('DTSTART:20261202T020000Z');
    expect(ics).toContain('DTEND:20261202T030000Z');
    expect(ics).toContain('SUMMARY:Giao ban\\, tuần 1');
    expect(ics).toContain('LOCATION:Phòng 2');
    expect(ics).toContain('Mục 1\\nMục 2');
    expect(ics.split('\r\n').filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
  });

  it('prefills a Google Calendar event', () => {
    const url = new URL(googleCalendarUrl(meeting));
    expect(url.searchParams.get('dates')).toBe('20261202T020000Z/20261202T030000Z');
    expect(url.searchParams.get('text')).toBe('Giao ban, tuần 1');
  });
});

describe('calendar helpers', () => {
  it('starts weeks on Monday', () => {
    // Wed 2 Dec 2026 → Mon 30 Nov 2026; Sunday 6 Dec belongs to the same week.
    expect(localDateKey(startOfWeek(new Date(2026, 11, 2, 15)))).toBe('2026-11-30');
    expect(localDateKey(startOfWeek(new Date(2026, 11, 6, 23)))).toBe('2026-11-30');
    expect(localDateKey(startOfWeek(new Date(2026, 11, 7)))).toBe('2026-12-07');
  });

  it('lays out a month as 6 weeks from the Monday before the 1st', () => {
    const days = monthGridDays(new Date(2026, 11, 15));
    expect(days).toHaveLength(42);
    expect(localDateKey(days[0]!)).toBe('2026-11-30');
    expect(localDateKey(days[41]!)).toBe('2027-01-10');
  });

  it('parses only real date keys', () => {
    expect(localDateKey(parseDateKey('2026-12-02')!)).toBe('2026-12-02');
    expect(parseDateKey('2026-02-30')).toBeNull();
    expect(parseDateKey('hôm nay')).toBeNull();
  });

  it('puts overlapping meetings side by side and lets others take the full width', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 2, h, m).toISOString();
    const a = { id: 'a', startAt: at(9), endAt: at(10) };
    const b = { id: 'b', startAt: at(9, 30), endAt: at(11) };
    const c = { id: 'c', startAt: at(10), endAt: at(10, 30) }; // reuses a's column, same group as b
    const d = { id: 'd', startAt: at(14), endAt: at(15) };
    const byId = Object.fromEntries(layoutDay([d, c, b, a]).map((l) => [l.item.id, l]));
    expect(byId.a).toMatchObject({ column: 0, columns: 2 });
    expect(byId.b).toMatchObject({ column: 1, columns: 2 });
    expect(byId.c).toMatchObject({ column: 0, columns: 2 });
    expect(byId.d).toMatchObject({ column: 0, columns: 1 });
  });
});
