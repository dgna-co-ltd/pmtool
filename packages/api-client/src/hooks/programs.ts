import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateProgramInput,
  ProgramDetailDto,
  ProgramDto,
  UpdateProgramInput,
} from '@pmtool/shared-types';
import { apiRequest } from '../http-client';
import { projectKeys } from './projects';

export const programKeys = {
  all: (orgSlug: string) => ['organizations', orgSlug, 'programs'] as const,
  list: (orgSlug: string) => ['organizations', orgSlug, 'programs', 'list'] as const,
  detail: (orgSlug: string, programKey: string) => ['organizations', orgSlug, 'programs', 'detail', programKey] as const,
};

const base = (orgSlug: string) => `/api/v1/organizations/${orgSlug}/programs`;

export function usePrograms(orgSlug: string | undefined) {
  return useQuery({
    queryKey: programKeys.list(orgSlug ?? ''),
    queryFn: () => apiRequest<ProgramDto[]>(base(orgSlug!)),
    enabled: Boolean(orgSlug),
  });
}

export function useProgram(orgSlug: string | undefined, programKey: string | undefined) {
  return useQuery({
    queryKey: programKeys.detail(orgSlug ?? '', programKey ?? ''),
    queryFn: () => apiRequest<ProgramDetailDto>(`${base(orgSlug!)}/${programKey}`),
    enabled: Boolean(orgSlug) && Boolean(programKey),
  });
}

/** After any change: the program lists and pages, and the project list (which shows each project's program). */
function useRefresh(orgSlug: string | undefined) {
  const queryClient = useQueryClient();
  return (program?: ProgramDetailDto) => {
    if (program) queryClient.setQueryData(programKeys.detail(orgSlug ?? '', program.key), program);
    queryClient.invalidateQueries({
      queryKey: programKeys.all(orgSlug ?? ''),
      predicate: (q) => !program || q.queryKey[4] !== program.key,
    });
    queryClient.invalidateQueries({ queryKey: projectKeys.list(orgSlug ?? '') });
  };
}

export function useCreateProgram(orgSlug: string | undefined) {
  const refresh = useRefresh(orgSlug);
  return useMutation({
    mutationFn: (input: CreateProgramInput) =>
      apiRequest<ProgramDetailDto>(base(orgSlug!), { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

export function useUpdateProgram(orgSlug: string | undefined, programKey: string | undefined) {
  const refresh = useRefresh(orgSlug);
  return useMutation({
    mutationFn: (input: UpdateProgramInput) =>
      apiRequest<ProgramDetailDto>(`${base(orgSlug!)}/${programKey}`, { method: 'PATCH', body: input }),
    onSuccess: refresh,
  });
}

export function useDeleteProgram(orgSlug: string | undefined, programKey: string | undefined) {
  const queryClient = useQueryClient();
  const refresh = useRefresh(orgSlug);
  return useMutation({
    mutationFn: () => apiRequest<void>(`${base(orgSlug!)}/${programKey}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: programKeys.detail(orgSlug ?? '', programKey ?? '') });
      refresh();
    },
  });
}

export function useAddProgramProject(orgSlug: string | undefined, programKey: string | undefined) {
  const refresh = useRefresh(orgSlug);
  return useMutation({
    mutationFn: (projectId: string) =>
      apiRequest<ProgramDetailDto>(`${base(orgSlug!)}/${programKey}/projects`, {
        method: 'POST',
        body: { projectId },
      }),
    onSuccess: refresh,
  });
}

export function useRemoveProgramProject(orgSlug: string | undefined, programKey: string | undefined) {
  const refresh = useRefresh(orgSlug);
  return useMutation({
    mutationFn: (projectId: string) =>
      apiRequest<ProgramDetailDto>(`${base(orgSlug!)}/${programKey}/projects/${projectId}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}
