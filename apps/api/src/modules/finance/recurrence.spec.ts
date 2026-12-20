import { describe, expect, it } from 'vitest';
import {
  dueOccurrences,
  firstOnOrAfter,
  followingOccurrence,
} from './recurrence';

describe('monthly recurrence', () => {
  it('keeps the day of month, moving to the last day in shorter months and back again', () => {
    const start = '2026-01-31';
    const seen = [start];
    for (let i = 0; i < 4; i++)
      seen.push(followingOccurrence(start, seen.at(-1)!));
    expect(seen).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);
    expect(followingOccurrence('2028-01-30', '2028-01-30')).toBe('2028-02-29');
    expect(followingOccurrence('2026-12-05', '2026-12-05')).toBe('2027-01-05');
  });

  it('lists the months already due, stopping at today or the end date', () => {
    expect(
      dueOccurrences('2026-09-10', '2026-09-10', '2026-12-20', null),
    ).toEqual({
      due: ['2026-09-10', '2026-10-10', '2026-11-10', '2026-12-10'],
      next: '2027-01-10',
    });
    expect(
      dueOccurrences('2026-09-10', '2026-09-10', '2026-12-20', '2026-10-31'),
    ).toEqual({ due: ['2026-09-10', '2026-10-10'], next: '2026-11-10' });
    // Due today counts; a future start writes nothing yet.
    expect(
      dueOccurrences('2026-12-20', '2026-12-20', '2026-12-20', null).due,
    ).toEqual(['2026-12-20']);
    expect(
      dueOccurrences('2027-01-05', '2027-01-05', '2026-12-20', null),
    ).toEqual({ due: [], next: '2027-01-05' });
    expect(
      dueOccurrences('2000-01-01', '2000-01-01', '2026-12-20', null, 5).due,
    ).toHaveLength(5);
  });

  it('finds the first occurrence on or after a day (used when resuming)', () => {
    expect(firstOnOrAfter('2026-03-15', '2026-12-10')).toBe('2026-12-15');
    expect(firstOnOrAfter('2026-03-15', '2026-12-15')).toBe('2026-12-15');
    expect(firstOnOrAfter('2026-03-15', '2026-12-16')).toBe('2027-01-15');
    expect(firstOnOrAfter('2026-03-15', '2026-01-01')).toBe('2026-03-15');
    expect(firstOnOrAfter('2026-01-31', '2026-02-10')).toBe('2026-02-28');
  });
});
