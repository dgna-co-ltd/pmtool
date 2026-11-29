'use client';

import { useMemo } from 'react';
import { useDepartments, useEmployees, useMe } from '@pmtool/api-client';
import type { DepartmentDto, EmployeeDto } from '@pmtool/shared-types';
import { usePermissions } from '../projects/use-permissions';

/** Everything the HR screens share: the chart's data, lookups, and what the caller may do with it. */
export function useHr(orgSlug: string) {
  const { data: me } = useMe();
  const { role, canSponsor } = usePermissions(orgSlug);
  const employeesQuery = useEmployees(orgSlug);
  const departmentsQuery = useDepartments(orgSlug);
  const employees = employeesQuery.data;
  const departments = departmentsQuery.data;

  return useMemo(() => {
    const employeeById = new Map<string, EmployeeDto>((employees ?? []).map((e) => [e.id, e]));
    const departmentById = new Map<string, DepartmentDto>(
      (departments ?? []).map((d) => [d.id, d]),
    );
    return {
      // The database sorts by byte order, which puts "Đ…" after "Z"; Vietnamese collation puts it after "D".
      employees: [...(employees ?? [])].sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi')),
      departments: departments ?? [],
      employeeById,
      departmentById,
      isLoading: employeesQuery.isLoading || departmentsQuery.isLoading,
      /** Show OWNER/ADMIN controls (optimistic while the role loads, like the rest of the app — the API decides). */
      canManageHr: canSponsor,
      /** Known OWNER/ADMIN — used before requesting gated data, where an optimistic guess would just 403. */
      isHrAdmin: role === 'OWNER' || role === 'ADMIN',
      meId: me?.id,
      myRecord: me ? (employees ?? []).find((e) => e.userId === me.id) : undefined,
    };
  }, [
    employees,
    departments,
    employeesQuery.isLoading,
    departmentsQuery.isLoading,
    canSponsor,
    role,
    me,
  ]);
}

/** A `YYYY-MM-DD` day in the reader's locale, without any timezone shift. */
export function formatDay(value: string | null, locale: string): string | null {
  if (!value) return null;
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00Z`));
}

export const STATUS_BADGE = {
  ACTIVE: 'success',
  ON_LEAVE: 'warning',
  TERMINATED: 'neutral',
} as const;
