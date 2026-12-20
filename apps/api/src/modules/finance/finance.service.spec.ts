import { describe, expect, it } from 'vitest';
import { lastTwelveMonths } from './finance.service';

describe('lastTwelveMonths', () => {
  it('ends with the current month and crosses the year boundary', () => {
    const months = lastTwelveMonths('2026-03-31');
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2025-04');
    expect(months.at(-1)).toBe('2026-03');
  });

  it('covers a full calendar year in December', () => {
    expect(lastTwelveMonths('2026-12-20')).toEqual(
      Array.from(
        { length: 12 },
        (_, i) => `2026-${String(i + 1).padStart(2, '0')}`,
      ),
    );
  });
});
