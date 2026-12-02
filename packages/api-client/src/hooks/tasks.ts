import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CommentDto,
  CreateCommentInput,
  CreateDependencyInput,
  CreateTaskInput,
  DependencyDto,
  ImportTasksCsvInput,
  ImportTasksResultDto,
  MoveTaskInput,
  TaskDto,
  TaskHistoryEntryDto,
  UpdateTaskInput,
} from '@pmtool/shared-types';
import { apiRequest, apiRequestText } from '../http-client';

function base(orgSlug: string, projectKey: string) {
  return `/api/v1/organizations/${orgSlug}/projects/${projectKey}`;
}

export const taskKeys = {
  list: (orgSlug: string, projectKey: string, parentTaskId?: string | null) =>
    ['organizations', orgSlug, 'projects', projectKey, 'tasks', parentTaskId ?? 'all'] as const,
  detail: (orgSlug: string, projectKey: string, taskId: string) =>
    ['organizations', orgSlug, 'projects', projectKey, 'tasks', 'detail', taskId] as const,
  comments: (orgSlug: string, projectKey: string, taskId: string) =>
    ['organizations', orgSlug, 'projects', projectKey, 'tasks', taskId, 'comments'] as const,
  dependencies: (orgSlug: string, projectKey: string) =>
    ['organizations', orgSlug, 'projects', projectKey, 'dependencies'] as const,
};

export function useTasks(orgSlug: string | undefined, projectKey: string | undefined) {
  return useQuery({
    queryKey: taskKeys.list(orgSlug ?? '', projectKey ?? ''),
    queryFn: () => apiRequest<TaskDto[]>(`${base(orgSlug!, projectKey!)}/tasks`),
    enabled: Boolean(orgSlug) && Boolean(projectKey),
  });
}

export function useTask(
  orgSlug: string | undefined,
  projectKey: string | undefined,
  taskId: string | undefined,
) {
  return useQuery({
    queryKey: taskKeys.detail(orgSlug ?? '', projectKey ?? '', taskId ?? ''),
    queryFn: () => apiRequest<TaskDto>(`${base(orgSlug!, projectKey!)}/tasks/${taskId}`),
    enabled: Boolean(orgSlug) && Boolean(projectKey) && Boolean(taskId),
  });
}

/** Under the tasks prefix so any task mutation refreshes it. */
export function useTaskHistory(
  orgSlug: string | undefined,
  projectKey: string | undefined,
  taskId: string | undefined,
) {
  return useQuery({
    queryKey: [
      'organizations',
      orgSlug ?? '',
      'projects',
      projectKey ?? '',
      'tasks',
      'history',
      taskId ?? '',
    ] as const,
    queryFn: () =>
      apiRequest<TaskHistoryEntryDto[]>(`${base(orgSlug!, projectKey!)}/tasks/${taskId}/history`),
    enabled: Boolean(orgSlug) && Boolean(projectKey) && Boolean(taskId),
  });
}

function invalidateProjectTasks(
  queryClient: ReturnType<typeof useQueryClient>,
  orgSlug: string,
  projectKey: string,
) {
  queryClient.invalidateQueries({
    queryKey: ['organizations', orgSlug, 'projects', projectKey, 'tasks'],
  });
  // Sprint load totals are derived from tasks.
  queryClient.invalidateQueries({
    queryKey: ['organizations', orgSlug, 'projects', projectKey, 'sprints'],
  });
}

/** Fields an edit can be shown with before the server answers; the rest (assignees, derived values) wait for the response. */
const OPTIMISTIC_FIELDS = [
  'title',
  'description',
  'status',
  'priority',
  'startDate',
  'dueDate',
  'estimateHours',
  'percentComplete',
  'isMilestone',
  'nodeType',
  'storyPoints',
  'sprintId',
] as const;

/** The task as it will look once `input` is saved, as far as the client can tell. */
export function applyTaskPatch(task: TaskDto, input: UpdateTaskInput): TaskDto {
  const next: Record<string, unknown> = { ...task };
  for (const field of OPTIMISTIC_FIELDS) {
    if (input[field] !== undefined) next[field] = input[field];
  }
  return next as TaskDto;
}

/** The task and every task under it — what a delete removes, since subtasks cascade. */
export function subtreeIds(tasks: TaskDto[], rootId: string): Set<string> {
  const ids = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of tasks) {
      if (t.parentTaskId && ids.has(t.parentTaskId) && !ids.has(t.id)) {
        ids.add(t.id);
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * Shows an edit in the cached list and detail at once, so a click or keystroke never waits on the
 * network; the server's answer then replaces the guess, and a failure puts the old values back.
 */
function useOptimisticTaskUpdate(orgSlug: string | undefined, projectKey: string | undefined) {
  const queryClient = useQueryClient();
  const org = orgSlug ?? '';
  const key = projectKey ?? '';
  const listKey = taskKeys.list(org, key);

  return useMutation({
    mutationFn: ({ taskId, input }: { taskId: string; input: UpdateTaskInput }) =>
      apiRequest<TaskDto>(`${base(orgSlug!, projectKey!)}/tasks/${taskId}`, {
        method: 'PATCH',
        body: input,
      }),
    onMutate: async ({ taskId, input }) => {
      const detailKey = taskKeys.detail(org, key, taskId);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: listKey, exact: true }),
        queryClient.cancelQueries({ queryKey: detailKey, exact: true }),
      ]);
      const previousList = queryClient.getQueryData<TaskDto[]>(listKey);
      const previousDetail = queryClient.getQueryData<TaskDto>(detailKey);
      if (previousList) {
        queryClient.setQueryData<TaskDto[]>(
          listKey,
          previousList.map((t) => (t.id === taskId ? applyTaskPatch(t, input) : t)),
        );
      }
      if (previousDetail)
        queryClient.setQueryData(detailKey, applyTaskPatch(previousDetail, input));
      return { previousList, previousDetail, detailKey };
    },
    onError: (_err, _vars, context) => {
      if (context?.previousList) queryClient.setQueryData(listKey, context.previousList);
      if (context?.previousDetail)
        queryClient.setQueryData(context.detailKey, context.previousDetail);
    },
    onSuccess: (task) => {
      queryClient.setQueryData(taskKeys.detail(org, key, task.id), task);
      queryClient.setQueryData<TaskDto[]>(listKey, (list) =>
        list?.map((t) => (t.id === task.id ? task : t)),
      );
    },
    onSettled: () => invalidateProjectTasks(queryClient, org, key),
  });
}

export function useCreateTask(orgSlug: string | undefined, projectKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTaskInput) =>
      apiRequest<TaskDto>(`${base(orgSlug!, projectKey!)}/tasks`, { method: 'POST', body: input }),
    onSuccess: (task, input) => {
      // Shown straight away; the refetch below then brings in anything the server derived (e.g. a parent's progress).
      queryClient.setQueryData<TaskDto[]>(taskKeys.list(orgSlug ?? '', projectKey ?? ''), (list) =>
        list && !list.some((t) => t.id === task.id) ? [...list, task] : list,
      );
      invalidateProjectTasks(queryClient, orgSlug ?? '', projectKey ?? '');
      // An action item shows on its meeting's page.
      if (input.meetingId) queryClient.invalidateQueries({ queryKey: ['organizations', orgSlug ?? '', 'meetings'] });
    },
  });
}

export function useUpdateTask(
  orgSlug: string | undefined,
  projectKey: string | undefined,
  taskId: string | undefined,
) {
  const byId = useOptimisticTaskUpdate(orgSlug, projectKey);
  return {
    ...byId,
    mutate: (input: UpdateTaskInput, options?: Parameters<typeof byId.mutate>[1]) =>
      byId.mutate({ taskId: taskId!, input }, options),
  };
}

/** Like useUpdateTask, but takes the taskId per-call instead of fixing it at hook creation — for lists (e.g. the Gantt) where any row can be the target. */
export function useUpdateTaskById(orgSlug: string | undefined, projectKey: string | undefined) {
  return useOptimisticTaskUpdate(orgSlug, projectKey);
}

/** Optimistically applies the move to the cached task list so a Kanban drag feels instant, rolling back on failure. */
export function useMoveTask(orgSlug: string | undefined, projectKey: string | undefined) {
  const queryClient = useQueryClient();
  const listKey = taskKeys.list(orgSlug ?? '', projectKey ?? '');

  return useMutation({
    mutationFn: ({ taskId, input }: { taskId: string; input: MoveTaskInput }) =>
      apiRequest<TaskDto>(`${base(orgSlug!, projectKey!)}/tasks/${taskId}/move`, {
        method: 'PATCH',
        body: input,
      }),
    onMutate: async ({ taskId, input }) => {
      await queryClient.cancelQueries({ queryKey: listKey });
      const previous = queryClient.getQueryData<TaskDto[]>(listKey);
      if (previous) {
        queryClient.setQueryData<TaskDto[]>(
          listKey,
          previous.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  boardColumnId:
                    input.boardColumnId !== undefined ? input.boardColumnId : t.boardColumnId,
                  parentTaskId:
                    input.parentTaskId !== undefined ? input.parentTaskId : t.parentTaskId,
                  orderIndex: input.orderIndex,
                }
              : t,
          ),
        );
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(listKey, context.previous);
    },
    onSettled: () => invalidateProjectTasks(queryClient, orgSlug ?? '', projectKey ?? ''),
  });
}

export function useDuplicateTask(orgSlug: string | undefined, projectKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) =>
      apiRequest<TaskDto>(`${base(orgSlug!, projectKey!)}/tasks/${taskId}/duplicate`, {
        method: 'POST',
      }),
    onSuccess: () => invalidateProjectTasks(queryClient, orgSlug ?? '', projectKey ?? ''),
  });
}

/** Takes the task and its subtasks off the list at once; they come back if the server refuses. */
export function useDeleteTask(orgSlug: string | undefined, projectKey: string | undefined) {
  const queryClient = useQueryClient();
  const listKey = taskKeys.list(orgSlug ?? '', projectKey ?? '');
  return useMutation({
    mutationFn: (taskId: string) =>
      apiRequest<void>(`${base(orgSlug!, projectKey!)}/tasks/${taskId}`, { method: 'DELETE' }),
    onMutate: async (taskId) => {
      await queryClient.cancelQueries({ queryKey: listKey, exact: true });
      const previous = queryClient.getQueryData<TaskDto[]>(listKey);
      if (previous) {
        const gone = subtreeIds(previous, taskId);
        queryClient.setQueryData<TaskDto[]>(
          listKey,
          previous.filter((t) => !gone.has(t.id)),
        );
      }
      return { previous };
    },
    onError: (_err, _taskId, context) => {
      if (context?.previous) queryClient.setQueryData(listKey, context.previous);
    },
    onSettled: () => invalidateProjectTasks(queryClient, orgSlug ?? '', projectKey ?? ''),
  });
}

export function useComments(
  orgSlug: string | undefined,
  projectKey: string | undefined,
  taskId: string | undefined,
) {
  return useQuery({
    queryKey: taskKeys.comments(orgSlug ?? '', projectKey ?? '', taskId ?? ''),
    queryFn: () =>
      apiRequest<CommentDto[]>(`${base(orgSlug!, projectKey!)}/tasks/${taskId}/comments`),
    enabled: Boolean(orgSlug) && Boolean(projectKey) && Boolean(taskId),
  });
}

export function useCreateComment(
  orgSlug: string | undefined,
  projectKey: string | undefined,
  taskId: string | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCommentInput) =>
      apiRequest<CommentDto>(`${base(orgSlug!, projectKey!)}/tasks/${taskId}/comments`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: taskKeys.comments(orgSlug ?? '', projectKey ?? '', taskId ?? ''),
      });
    },
  });
}

export function useDependencies(orgSlug: string | undefined, projectKey: string | undefined) {
  return useQuery({
    queryKey: taskKeys.dependencies(orgSlug ?? '', projectKey ?? ''),
    queryFn: () => apiRequest<DependencyDto[]>(`${base(orgSlug!, projectKey!)}/dependencies`),
    enabled: Boolean(orgSlug) && Boolean(projectKey),
  });
}

export function useCreateDependency(orgSlug: string | undefined, projectKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDependencyInput) =>
      apiRequest<DependencyDto>(`${base(orgSlug!, projectKey!)}/dependencies`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: taskKeys.dependencies(orgSlug ?? '', projectKey ?? ''),
      });
    },
  });
}

export function useDeleteDependency(orgSlug: string | undefined, projectKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dependencyId: string) =>
      apiRequest<void>(`${base(orgSlug!, projectKey!)}/dependencies/${dependencyId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: taskKeys.dependencies(orgSlug ?? '', projectKey ?? ''),
      });
    },
  });
}

export function useExportTasksCsv(orgSlug: string | undefined, projectKey: string | undefined) {
  return useMutation({
    mutationFn: () => apiRequestText(`${base(orgSlug!, projectKey!)}/task-csv/export`),
  });
}

/** Validates (`dryRun`) or performs an import of tasks from CSV text. */
export function useImportTasksCsv(orgSlug: string | undefined, projectKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ImportTasksCsvInput) =>
      apiRequest<ImportTasksResultDto>(`${base(orgSlug!, projectKey!)}/task-csv/import`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: (result) => {
      if (result.committed) invalidateProjectTasks(queryClient, orgSlug ?? '', projectKey ?? '');
    },
  });
}
