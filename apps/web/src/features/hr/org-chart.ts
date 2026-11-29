import type { DepartmentDto, EmployeeDto } from '@pmtool/shared-types';

export interface DepartmentNode {
  department: DepartmentDto;
  head: EmployeeDto | null;
  /** People placed directly in this department, the head first. */
  members: EmployeeDto[];
  children: DepartmentNode[];
  /** People in this department and everything below it. */
  total: number;
}

export interface PersonNode {
  employee: EmployeeDto;
  reports: PersonNode[];
}

const byName = (a: EmployeeDto, b: EmployeeDto) => a.fullName.localeCompare(b.fullName, 'vi');
const byOrder = (a: DepartmentDto, b: DepartmentDto) =>
  a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'vi');

/**
 * The department tree with its people. A department whose parent is missing becomes a root, and a loop that
 * somehow got into the data is cut rather than recursed into forever. People with no (known) department are
 * returned separately.
 */
export function buildDepartmentTree(
  departments: readonly DepartmentDto[],
  employees: readonly EmployeeDto[],
): { roots: DepartmentNode[]; unassigned: EmployeeDto[] } {
  const ids = new Set(departments.map((d) => d.id));
  const byId = new Map(employees.map((e) => [e.id, e]));
  const childrenOf = new Map<string | null, DepartmentDto[]>();
  for (const d of departments) {
    const parent = d.parentId && ids.has(d.parentId) && d.parentId !== d.id ? d.parentId : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), d]);
  }
  const membersOf = new Map<string, EmployeeDto[]>();
  const unassigned: EmployeeDto[] = [];
  for (const e of employees) {
    if (e.departmentId && ids.has(e.departmentId)) {
      membersOf.set(e.departmentId, [...(membersOf.get(e.departmentId) ?? []), e]);
    } else unassigned.push(e);
  }

  const visited = new Set<string>();
  const build = (d: DepartmentDto): DepartmentNode => {
    visited.add(d.id);
    const head = d.headId ? (byId.get(d.headId) ?? null) : null;
    const members = [...(membersOf.get(d.id) ?? [])].sort((a, b) =>
      a.id === head?.id ? -1 : b.id === head?.id ? 1 : byName(a, b),
    );
    const children = [...(childrenOf.get(d.id) ?? [])]
      .filter((c) => !visited.has(c.id))
      .sort(byOrder)
      .map(build);
    return {
      department: d,
      head,
      members,
      children,
      total: members.length + children.reduce((n, c) => n + c.total, 0),
    };
  };

  const roots = [...(childrenOf.get(null) ?? [])].sort(byOrder).map(build);
  // Departments only reachable through a loop (A → B → A) never hang off a root; show them at the top level.
  for (const d of [...departments].sort(byOrder)) if (!visited.has(d.id)) roots.push(build(d));
  return { roots, unassigned: unassigned.sort(byName) };
}

/** Who reports to whom. People whose manager is not in the list are roots; loops are cut. */
export function buildReportingTree(employees: readonly EmployeeDto[]): PersonNode[] {
  const ids = new Set(employees.map((e) => e.id));
  const reportsOf = new Map<string | null, EmployeeDto[]>();
  for (const e of employees) {
    const manager =
      e.managerId && ids.has(e.managerId) && e.managerId !== e.id ? e.managerId : null;
    reportsOf.set(manager, [...(reportsOf.get(manager) ?? []), e]);
  }
  const visited = new Set<string>();
  const build = (e: EmployeeDto): PersonNode => {
    visited.add(e.id);
    return {
      employee: e,
      reports: [...(reportsOf.get(e.id) ?? [])]
        .filter((r) => !visited.has(r.id))
        .sort(byName)
        .map(build),
    };
  };
  const roots = [...(reportsOf.get(null) ?? [])].sort(byName).map(build);
  for (const e of [...employees].sort(byName)) if (!visited.has(e.id)) roots.push(build(e));
  return roots;
}

/**
 * Departments in tree order with their depth, for a <select>. `excludeSubtreeOf` drops a department and all
 * of its descendants — the places it cannot be moved under.
 */
export function departmentOptions(
  departments: readonly DepartmentDto[],
  excludeSubtreeOf?: string,
): { id: string; name: string; depth: number }[] {
  const out: { id: string; name: string; depth: number }[] = [];
  const walk = (nodes: DepartmentNode[], depth: number) => {
    for (const n of nodes) {
      if (n.department.id === excludeSubtreeOf) continue;
      out.push({ id: n.department.id, name: n.department.name, depth });
      walk(n.children, depth + 1);
    }
  };
  walk(buildDepartmentTree(departments, []).roots, 0);
  return out;
}

/** The people below someone in the reporting line — the ones who cannot become their manager. */
export function reportsBelow(employees: readonly EmployeeDto[], employeeId: string): Set<string> {
  const below = new Set<string>();
  const queue = [employeeId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const e of employees) {
      if (e.managerId === current && !below.has(e.id) && e.id !== employeeId) {
        below.add(e.id);
        queue.push(e.id);
      }
    }
  }
  return below;
}
