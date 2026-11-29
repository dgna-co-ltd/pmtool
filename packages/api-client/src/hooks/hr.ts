import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateDepartmentInput,
  CreateEmployeeInput,
  DepartmentDto,
  EmployeeDto,
  EmployeePersonalDto,
  SyncMembersResultDto,
  UpdateDepartmentInput,
  UpdateEmployeeInput,
  UpsertEmployeePersonalInput,
} from '@pmtool/shared-types';
import { apiRequest } from '../http-client';

export const hrKeys = {
  all: (orgSlug: string) => ['organizations', orgSlug, 'hr'] as const,
  departments: (orgSlug: string) => ['organizations', orgSlug, 'hr', 'departments'] as const,
  employees: (orgSlug: string) => ['organizations', orgSlug, 'hr', 'employees'] as const,
  employee: (orgSlug: string, id: string) =>
    ['organizations', orgSlug, 'hr', 'employees', id] as const,
  personal: (orgSlug: string, id: string) =>
    ['organizations', orgSlug, 'hr', 'personal', id] as const,
};

const base = (orgSlug: string | undefined) => `/api/v1/organizations/${orgSlug}`;

export function useDepartments(orgSlug: string | undefined) {
  return useQuery({
    queryKey: hrKeys.departments(orgSlug ?? ''),
    queryFn: () => apiRequest<DepartmentDto[]>(`${base(orgSlug)}/departments`),
    enabled: Boolean(orgSlug),
  });
}

export function useEmployees(orgSlug: string | undefined) {
  return useQuery({
    queryKey: hrKeys.employees(orgSlug ?? ''),
    queryFn: () => apiRequest<EmployeeDto[]>(`${base(orgSlug)}/employees`),
    enabled: Boolean(orgSlug),
  });
}

export function useEmployee(orgSlug: string | undefined, employeeId: string | undefined) {
  return useQuery({
    queryKey: hrKeys.employee(orgSlug ?? '', employeeId ?? ''),
    queryFn: () => apiRequest<EmployeeDto>(`${base(orgSlug)}/employees/${employeeId}`),
    enabled: Boolean(orgSlug) && Boolean(employeeId),
  });
}

/** Only fetch when the caller may see it (OWNER/ADMIN or the person themselves) — otherwise it is a 403. */
export function useEmployeePersonal(
  orgSlug: string | undefined,
  employeeId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: hrKeys.personal(orgSlug ?? '', employeeId ?? ''),
    queryFn: () =>
      apiRequest<EmployeePersonalDto>(`${base(orgSlug)}/employees/${employeeId}/personal`),
    enabled: enabled && Boolean(orgSlug) && Boolean(employeeId),
    // Personal data should not linger in the cache after the page is left.
    gcTime: 0,
  });
}

/** Every HR mutation can move people and departments around the chart, so all of it is refreshed. */
function useHrMutation<TInput, TResult>(
  orgSlug: string | undefined,
  fn: (input: TInput) => Promise<TResult>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: hrKeys.all(orgSlug ?? '') });
    },
  });
}

export function useCreateDepartment(orgSlug: string | undefined) {
  return useHrMutation(orgSlug, (input: CreateDepartmentInput) =>
    apiRequest<DepartmentDto>(`${base(orgSlug)}/departments`, { method: 'POST', body: input }),
  );
}

export function useUpdateDepartment(orgSlug: string | undefined) {
  return useHrMutation(orgSlug, ({ id, ...input }: UpdateDepartmentInput & { id: string }) =>
    apiRequest<DepartmentDto>(`${base(orgSlug)}/departments/${id}`, {
      method: 'PATCH',
      body: input,
    }),
  );
}

export function useDeleteDepartment(orgSlug: string | undefined) {
  return useHrMutation(orgSlug, (id: string) =>
    apiRequest<void>(`${base(orgSlug)}/departments/${id}`, { method: 'DELETE' }),
  );
}

export function useCreateEmployee(orgSlug: string | undefined) {
  return useHrMutation(orgSlug, (input: CreateEmployeeInput) =>
    apiRequest<EmployeeDto>(`${base(orgSlug)}/employees`, { method: 'POST', body: input }),
  );
}

export function useUpdateEmployee(orgSlug: string | undefined) {
  return useHrMutation(orgSlug, ({ id, ...input }: UpdateEmployeeInput & { id: string }) =>
    apiRequest<EmployeeDto>(`${base(orgSlug)}/employees/${id}`, { method: 'PATCH', body: input }),
  );
}

export function useDeleteEmployee(orgSlug: string | undefined) {
  return useHrMutation(orgSlug, (id: string) =>
    apiRequest<void>(`${base(orgSlug)}/employees/${id}`, { method: 'DELETE' }),
  );
}

export function useSyncEmployeesFromMembers(orgSlug: string | undefined) {
  return useHrMutation(orgSlug, () =>
    apiRequest<SyncMembersResultDto>(`${base(orgSlug)}/employees/sync-members`, { method: 'POST' }),
  );
}

export function useUpsertEmployeePersonal(
  orgSlug: string | undefined,
  employeeId: string | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpsertEmployeePersonalInput) =>
      apiRequest<EmployeePersonalDto>(`${base(orgSlug)}/employees/${employeeId}/personal`, {
        method: 'PUT',
        body: input,
      }),
    onSuccess: (personal) => {
      queryClient.setQueryData(hrKeys.personal(orgSlug ?? '', employeeId ?? ''), personal);
    },
  });
}
