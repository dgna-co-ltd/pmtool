import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateMeetingInput,
  ListMeetingsQuery,
  MeetingDetailDto,
  MeetingDto,
  MeetingSeriesScope,
  RespondMeetingInput,
  UpdateMeetingInput,
} from '@pmtool/shared-types';
import { apiRequest } from '../http-client';

function base(orgSlug: string) {
  return `/api/v1/organizations/${orgSlug}/meetings`;
}

export const meetingKeys = {
  all: (orgSlug: string) => ['organizations', orgSlug, 'meetings'] as const,
  list: (orgSlug: string, q: ListMeetingsQuery) => ['organizations', orgSlug, 'meetings', 'list', q] as const,
  detail: (orgSlug: string, id: string) => ['organizations', orgSlug, 'meetings', 'detail', id] as const,
};

function toQueryString(q: ListMeetingsQuery): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export function useMeetings(orgSlug: string | undefined, q: ListMeetingsQuery) {
  return useQuery({
    queryKey: meetingKeys.list(orgSlug ?? '', q),
    queryFn: () => apiRequest<MeetingDto[]>(`${base(orgSlug!)}${toQueryString(q)}`),
    enabled: Boolean(orgSlug),
    // Moving to another week/month keeps the last result on screen until the new one arrives (no empty flash).
    placeholderData: (previous) => previous,
  });
}

export function useMeeting(orgSlug: string | undefined, meetingId: string | undefined) {
  return useQuery({
    queryKey: meetingKeys.detail(orgSlug ?? '', meetingId ?? ''),
    queryFn: () => apiRequest<MeetingDetailDto>(`${base(orgSlug!)}/${meetingId}`),
    enabled: Boolean(orgSlug) && Boolean(meetingId),
  });
}

/**
 * Puts a fresh detail into the cache and refetches every list (times, attendees and answers show there) — and,
 * with `everything`, the other meetings' details too (a change to a series reaches its other occurrences).
 */
function useSettle(orgSlug: string | undefined) {
  const queryClient = useQueryClient();
  return (meeting?: MeetingDetailDto, everything = false) => {
    if (meeting) queryClient.setQueryData(meetingKeys.detail(orgSlug ?? '', meeting.id), meeting);
    queryClient.invalidateQueries({
      queryKey: everything ? meetingKeys.all(orgSlug ?? '') : [...meetingKeys.all(orgSlug ?? ''), 'list'],
      predicate: (q) => !meeting || q.queryKey[4] !== meeting.id,
    });
  };
}

export function useCreateMeeting(orgSlug: string | undefined) {
  const settle = useSettle(orgSlug);
  return useMutation({
    mutationFn: (input: CreateMeetingInput) =>
      apiRequest<MeetingDetailDto>(base(orgSlug!), { method: 'POST', body: input }),
    onSuccess: (m) => settle(m),
  });
}

export function useUpdateMeeting(orgSlug: string | undefined, meetingId: string | undefined) {
  const settle = useSettle(orgSlug);
  return useMutation({
    mutationFn: (input: UpdateMeetingInput) =>
      apiRequest<MeetingDetailDto>(`${base(orgSlug!)}/${meetingId}`, { method: 'PATCH', body: input }),
    onSuccess: (m, input) => settle(m, Boolean(m.seriesId) || input.repeatWeeks !== undefined || Boolean(input.scope)),
  });
}

export function useRespondMeeting(orgSlug: string | undefined, meetingId: string | undefined) {
  const settle = useSettle(orgSlug);
  return useMutation({
    mutationFn: (input: RespondMeetingInput) =>
      apiRequest<MeetingDetailDto>(`${base(orgSlug!)}/${meetingId}/response`, { method: 'POST', body: input }),
    onSuccess: (m) => settle(m),
  });
}

export function useDeleteMeeting(orgSlug: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ meetingId, scope }: { meetingId: string; scope?: MeetingSeriesScope }) =>
      apiRequest<{ deleted: number }>(`${base(orgSlug!)}/${meetingId}${scope ? `?scope=${scope}` : ''}`, {
        method: 'DELETE',
      }),
    onSuccess: (_res, { meetingId }) => {
      queryClient.removeQueries({ queryKey: meetingKeys.detail(orgSlug ?? '', meetingId) });
      queryClient.invalidateQueries({ queryKey: meetingKeys.all(orgSlug ?? '') });
    },
  });
}
