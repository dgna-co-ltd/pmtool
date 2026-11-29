/**
 * Would pointing `nodeId` at `newParentId` close a loop? `parentOf` maps each node to its current parent
 * (department → parent department, employee → manager). Walks up from the proposed parent; reaching the node
 * itself means the node would become its own ancestor. A loop already present in the data stops the walk
 * instead of hanging it.
 */
export function wouldCreateCycle(
  parentOf: ReadonlyMap<string, string | null>,
  nodeId: string,
  newParentId: string | null,
): boolean {
  const seen = new Set<string>();
  let current = newParentId;
  while (current !== null && !seen.has(current)) {
    if (current === nodeId) return true;
    seen.add(current);
    current = parentOf.get(current) ?? null;
  }
  return false;
}

/** `YYYY-MM-DD` → a Date at UTC midnight, as Prisma stores a `@db.Date`. */
export function toDbDate(
  value: string | null | undefined,
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

/** A `@db.Date` back to `YYYY-MM-DD`. */
export function fromDbDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}
