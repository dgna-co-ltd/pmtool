import type { DepartmentDto, EmployeeDto } from '@pmtool/shared-types';
import {
  buildDepartmentTree,
  buildReportingTree,
  departmentOptions,
  reportsBelow,
} from './org-chart';

const dept = (
  id: string,
  parentId: string | null = null,
  extra: Partial<DepartmentDto> = {},
): DepartmentDto => ({
  id,
  organizationId: 'o',
  name: id.toUpperCase(),
  code: null,
  description: null,
  parentId,
  headId: null,
  orderIndex: 0,
  createdAt: '',
  updatedAt: '',
  ...extra,
});
const emp = (id: string, extra: Partial<EmployeeDto> = {}): EmployeeDto => ({
  id,
  organizationId: 'o',
  userId: null,
  employeeCode: null,
  fullName: id,
  jobTitle: null,
  departmentId: null,
  managerId: null,
  workEmail: null,
  workPhone: null,
  startDate: null,
  endDate: null,
  contractType: null,
  status: 'ACTIVE',
  positions: [],
  createdAt: '',
  updatedAt: '',
  ...extra,
});

describe('buildDepartmentTree', () => {
  it('nests departments, puts the head first and counts everyone below', () => {
    const depts = [
      dept('board'),
      dept('tech', 'board', { headId: 'zed' }),
      dept('backend', 'tech'),
    ];
    const people = [
      emp('amy', { departmentId: 'tech' }),
      emp('zed', { departmentId: 'tech' }),
      emp('bo', { departmentId: 'backend' }),
      emp('free'),
    ];
    const { roots, unassigned } = buildDepartmentTree(depts, people);
    expect(roots.map((r) => r.department.id)).toEqual(['board']);
    const tech = roots[0]!.children[0]!;
    expect(tech.head?.id).toBe('zed');
    expect(tech.members.map((m) => m.id)).toEqual(['zed', 'amy']);
    expect(tech.total).toBe(3);
    expect(roots[0]!.total).toBe(3);
    expect(unassigned.map((e) => e.id)).toEqual(['free']);
  });

  it('shows a secondary position in its department and counts each person once', () => {
    const depts = [dept('board'), dept('tech', 'board'), dept('rnd', 'board')];
    const pos = (departmentId: string, managerId: string | null = null) => ({
      id: `p-${departmentId}`,
      departmentId,
      jobTitle: 'Lead',
      managerId,
    });
    const people = [
      emp('amy', { departmentId: 'tech', positions: [pos('rnd'), pos('board')] }),
      emp('bo', { departmentId: 'rnd' }),
    ];
    const { roots } = buildDepartmentTree(depts, people);
    const board = roots[0]!;
    const rnd = board.children.find((c) => c.department.id === 'rnd')!;
    expect(rnd.members.map((m) => m.id)).toEqual(['bo']);
    expect(rnd.secondary.map((s) => s.employee.id)).toEqual(['amy']);
    expect(rnd.total).toBe(2);
    expect(board.secondary.map((s) => s.employee.id)).toEqual(['amy']);
    expect(board.total).toBe(2);
  });

  it('survives a missing parent and a loop in the data', () => {
    const { roots } = buildDepartmentTree([dept('a', 'b'), dept('b', 'a'), dept('c', 'gone')], []);
    const ids = (nodes: typeof roots): string[] =>
      nodes.flatMap((n) => [n.department.id, ...ids(n.children)]);
    expect(ids(roots).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('buildReportingTree', () => {
  it('builds reporting lines and cuts loops', () => {
    const roots = buildReportingTree([
      emp('ceo'),
      emp('cto', { managerId: 'ceo' }),
      emp('dev', { managerId: 'cto' }),
      emp('x', { managerId: 'y' }),
      emp('y', { managerId: 'x' }),
    ]);
    expect(roots[0]!.employee.id).toBe('ceo');
    expect(roots[0]!.reports[0]!.reports[0]!.employee.id).toBe('dev');
    const count = (nodes: typeof roots): number =>
      nodes.reduce((n, p) => n + 1 + count(p.reports), 0);
    expect(count(roots)).toBe(5);
  });
});

describe('buildReportingTree with secondary positions', () => {
  it('lists people under the manager of their secondary position, without repeating the primary line', () => {
    const roots = buildReportingTree([
      emp('ceo'),
      emp('cto', { managerId: 'ceo' }),
      emp('dev', {
        managerId: 'cto',
        positions: [
          { id: 'p1', departmentId: 'rnd', jobTitle: null, managerId: 'ceo' },
          { id: 'p2', departmentId: 'qa', jobTitle: null, managerId: 'cto' },
        ],
      }),
    ]);
    const ceo = roots[0]!;
    expect(ceo.concurrent.map((c) => c.employee.id)).toEqual(['dev']);
    expect(ceo.reports[0]!.concurrent).toEqual([]);
  });
});

describe('select helpers', () => {
  it('lists departments in tree order without the moved department or its descendants', () => {
    const depts = [
      dept('board'),
      dept('tech', 'board'),
      dept('backend', 'tech'),
      dept('sales', 'board'),
    ];
    expect(departmentOptions(depts).map((o) => `${o.depth}${o.id}`)).toEqual([
      '0board',
      '1sales',
      '1tech',
      '2backend',
    ]);
    expect(departmentOptions(depts, 'tech').map((o) => o.id)).toEqual(['board', 'sales']);
  });

  it('finds everyone below a person in the reporting line', () => {
    const people = [
      emp('ceo'),
      emp('cto', { managerId: 'ceo' }),
      emp('dev', { managerId: 'cto' }),
      emp('cfo', { managerId: 'ceo' }),
    ];
    expect([...reportsBelow(people, 'cto')]).toEqual(['dev']);
    expect([...reportsBelow(people, 'ceo')].sort()).toEqual(['cfo', 'cto', 'dev']);
  });
});
