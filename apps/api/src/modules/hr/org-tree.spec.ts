import { fromDbDate, toDbDate, wouldCreateCycle } from './org-tree';

describe('wouldCreateCycle', () => {
  // a ← b ← c   (c reports to b, b reports to a)
  const tree = new Map<string, string | null>([
    ['a', null],
    ['b', 'a'],
    ['c', 'b'],
    ['d', null],
  ]);

  it('allows moving a node under an unrelated one or to the root', () => {
    expect(wouldCreateCycle(tree, 'c', 'd')).toBe(false);
    expect(wouldCreateCycle(tree, 'b', null)).toBe(false);
    expect(wouldCreateCycle(tree, 'd', 'c')).toBe(false);
  });

  it('refuses making a node its own parent or putting it under its own descendant', () => {
    expect(wouldCreateCycle(tree, 'a', 'a')).toBe(true);
    expect(wouldCreateCycle(tree, 'a', 'c')).toBe(true);
    expect(wouldCreateCycle(tree, 'b', 'c')).toBe(true);
  });

  it('terminates on a loop that is already in the data', () => {
    const broken = new Map<string, string | null>([
      ['x', 'y'],
      ['y', 'x'],
    ]);
    expect(wouldCreateCycle(broken, 'z', 'x')).toBe(false);
  });
});

describe('calendar dates', () => {
  it('round-trips YYYY-MM-DD without a timezone shift', () => {
    expect(fromDbDate(toDbDate('2026-01-31') as Date)).toBe('2026-01-31');
    expect(toDbDate(null)).toBeNull();
    expect(toDbDate(undefined)).toBeUndefined();
    expect(fromDbDate(null)).toBeNull();
  });
});
