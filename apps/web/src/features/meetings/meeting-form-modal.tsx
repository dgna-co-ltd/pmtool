'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ApiError,
  useCreateMeeting,
  useMe,
  useMeetings,
  useOrganizationMembers,
  useProjects,
  useUpdateMeeting,
} from '@pmtool/api-client';
import type { MeetingDetailDto, MeetingSeriesScope } from '@pmtool/shared-types';
import { Button, FormField, Input, Modal, Select } from '@pmtool/ui';
import { useRouter } from '../../i18n/navigation';
import { UserAvatar } from '../people/user-avatar';
import { SeriesScopeChoice, seriesScopes } from './meeting-series-scope';
import { addMinutes, localDateKey, localTime, localToIso, nextWholeHour, overlaps } from './meeting-time';

const DURATIONS = [15, 30, 45, 60, 90, 120] as const;
const REPEAT_OPTIONS = [0, 3, 7, 11, 25, 51] as const;

function minutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return eh! * 60 + em! - (sh! * 60 + sm!);
}

function shiftTime(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, Math.max(0, h! * 60 + m! + minutes));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Schedules a meeting, or edits one (`meeting` given). Times are entered in the viewer's own timezone.
 * A soft warning lists invitees who already have a meeting at that time; it never blocks saving.
 */
export function MeetingFormModal({
  orgSlug,
  open,
  onClose,
  meeting,
  projectKey,
  defaultStart,
}: {
  orgSlug: string;
  open: boolean;
  onClose: () => void;
  meeting?: MeetingDetailDto;
  /** Preselected (and fixed) project, when scheduling from a project's page. */
  projectKey?: string;
  /** Start of a new meeting, e.g. the calendar slot that was clicked. */
  defaultStart?: Date;
}) {
  // Remount on every open so the form starts from the meeting (or fresh defaults) each time.
  return open ? (
    <MeetingForm
      orgSlug={orgSlug}
      onClose={onClose}
      meeting={meeting}
      projectKey={projectKey}
      defaultStart={defaultStart}
    />
  ) : null;
}

function MeetingForm({
  orgSlug,
  onClose,
  meeting,
  projectKey: fixedProjectKey,
  defaultStart,
}: {
  orgSlug: string;
  onClose: () => void;
  meeting?: MeetingDetailDto;
  projectKey?: string;
  defaultStart?: Date;
}) {
  const t = useTranslations('meetings.form');
  const router = useRouter();
  const { data: me } = useMe();
  const { data: members } = useOrganizationMembers(orgSlug);
  const { data: projects } = useProjects(orgSlug);
  const create = useCreateMeeting(orgSlug);
  const update = useUpdateMeeting(orgSlug, meeting?.id);
  const editing = Boolean(meeting);

  const initialStart = meeting ? new Date(meeting.startAt) : (defaultStart ?? nextWholeHour());
  const initialEnd = meeting ? new Date(meeting.endAt) : addMinutes(initialStart, 60);
  const [title, setTitle] = useState(meeting?.title ?? '');
  const [date, setDate] = useState(localDateKey(initialStart));
  const [startTime, setStartTime] = useState(localTime(initialStart));
  const [endTime, setEndTime] = useState(localTime(initialEnd));
  const [projectKey, setProjectKey] = useState(meeting?.project?.key ?? fixedProjectKey ?? '');
  const [location, setLocation] = useState(meeting?.location ?? '');
  const [onlineUrl, setOnlineUrl] = useState(meeting?.onlineUrl ?? '');
  const [agenda, setAgenda] = useState(meeting?.agenda ?? '');
  // Editing: how many weekly occurrences follow this one now (counted from this meeting).
  const initialRepeat = meeting?.series ? meeting.followingCount : 0;
  const [repeatWeeks, setRepeatWeeks] = useState(initialRepeat);
  const repeatChanged = editing && repeatWeeks !== initialRepeat;
  const repeatOptions = [...new Set<number>([...REPEAT_OPTIONS, initialRepeat])].sort((a, b) => a - b);
  // A meeting in a series asks which occurrences a change applies to before saving (as Google Calendar does).
  const [askScope, setAskScope] = useState(false);
  const [scope, setScope] = useState<MeetingSeriesScope>('this');
  const [attendeeIds, setAttendeeIds] = useState<Set<string>>(
    () => new Set(meeting ? meeting.attendees.map((a) => a.userId) : []),
  );
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const organizerId = meeting?.organizer.id ?? me?.id;
  const duration = minutesBetween(startTime, endTime);
  const startIso = date && startTime ? localToIso(date, startTime) : null;
  const endIso = date && endTime ? localToIso(date, endTime) : null;

  // Who is already busy then — only meetings I'm allowed to see, so it's a hint, not a guarantee.
  const { data: sameTime } = useMeetings(orgSlug, {
    from: startIso ?? undefined,
    to: endIso ?? undefined,
  });
  const conflicts = useMemo(() => {
    if (!startIso || !endIso || duration <= 0) return [];
    const invited = new Set(attendeeIds);
    if (organizerId) invited.add(organizerId);
    const out: { name: string; title: string }[] = [];
    for (const m of sameTime ?? []) {
      if (m.id === meeting?.id || m.status === 'CANCELLED') continue;
      if (!overlaps(new Date(startIso), new Date(endIso), new Date(m.startAt), new Date(m.endAt))) continue;
      for (const a of m.attendees) {
        if (invited.has(a.userId) && a.response !== 'DECLINED') out.push({ name: a.fullName, title: m.title });
      }
    }
    return out;
  }, [sameTime, startIso, endIso, duration, attendeeIds, organizerId, meeting?.id]);

  const candidates = (members ?? []).filter((m) => m.userId !== organizerId && m.user);
  const shown = candidates.filter((m) =>
    search.trim() ? `${m.user!.fullName} ${m.user!.email}`.toLowerCase().includes(search.trim().toLowerCase()) : true,
  );

  const toggle = (id: string) =>
    setAttendeeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onStartChange = (value: string) => {
    // Keep the duration when the start moves.
    if (value && duration > 0) setEndTime(shiftTime(value, duration));
    setStartTime(value);
  };

  const pending = create.isPending || update.isPending;

  const saveEdit = (chosen?: MeetingSeriesScope) => {
    if (!meeting || !startIso || !endIso) return;
    const ids = [...attendeeIds].filter((id) => id !== organizerId);
    update.mutate(
      {
        title: title.trim(),
        startAt: startIso,
        endAt: endIso,
        location: location.trim() || null,
        onlineUrl: onlineUrl.trim() || null,
        agenda: agenda || null,
        attendeeIds: ids,
        scope: chosen,
        repeatWeeks: repeatChanged ? repeatWeeks : undefined,
      },
      {
        onSuccess: onClose,
        onError: (err: unknown) => {
          setAskScope(false);
          setError(err instanceof ApiError ? err.message : t('errorSave'));
        },
      },
    );
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) return setError(t('errorTitle'));
    if (!startIso || !endIso || duration <= 0) return setError(t('errorTime'));
    const ids = [...attendeeIds].filter((id) => id !== organizerId);
    const onError = (err: unknown) => setError(err instanceof ApiError ? err.message : t('errorSave'));
    if (meeting) {
      if (meeting.series) {
        setScope(seriesScopes(meeting, repeatChanged)[0]!);
        setAskScope(true);
        return;
      }
      saveEdit();
    } else {
      create.mutate(
        {
          title: title.trim(),
          startAt: startIso,
          endAt: endIso,
          projectKey: projectKey || undefined,
          location: location.trim() || undefined,
          onlineUrl: onlineUrl.trim() || undefined,
          agenda: agenda || undefined,
          attendeeIds: ids,
          repeatWeeks: repeatWeeks || undefined,
        },
        {
          onSuccess: (m) => {
            onClose();
            router.push(`/${orgSlug}/meetings/${m.id}`);
          },
          onError,
        },
      );
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={askScope ? t('scopeTitle') : editing ? t('editTitle') : t('createTitle')}
      className={askScope ? 'max-w-md' : 'max-w-2xl'}
    >
      {askScope && meeting && (
        <div className="flex flex-col gap-4">
          <SeriesScopeChoice
            meeting={meeting}
            value={scope}
            onChange={setScope}
            name="edit-scope"
            onlyFollowing={repeatChanged}
          />
          <p className="text-xs text-ink-muted">
            {repeatChanged ? t('scopeRepeatHint') : scope === 'this' ? t('scopeThisHint') : t('scopeOthersHint')}
          </p>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={() => setAskScope(false)}>
              {t('back')}
            </Button>
            <Button type="button" onClick={() => saveEdit(scope)} disabled={pending}>
              {t('apply')}
            </Button>
          </div>
        </div>
      )}
      <form onSubmit={submit} className={askScope ? 'hidden' : 'flex flex-col gap-4'}>
        <FormField label={t('title')} htmlFor="meeting-title">
          <Input
            id="meeting-title"
            autoFocus={!editing}
            maxLength={300}
            value={title}
            placeholder={t('titlePlaceholder')}
            onChange={(e) => setTitle(e.target.value)}
          />
        </FormField>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
          <FormField label={t('date')} htmlFor="meeting-date" className="col-span-2 sm:col-span-1">
            <Input id="meeting-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </FormField>
          <FormField label={t('start')} htmlFor="meeting-start">
            <Input
              id="meeting-start"
              type="time"
              required
              step={300}
              value={startTime}
              onChange={(e) => onStartChange(e.target.value)}
            />
          </FormField>
          <FormField label={t('end')} htmlFor="meeting-end">
            <Input
              id="meeting-end"
              type="time"
              required
              step={300}
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          </FormField>
        </div>
        <div className="-mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t('duration')}>
          {DURATIONS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setEndTime(shiftTime(startTime, d))}
              aria-pressed={duration === d}
              className={
                duration === d
                  ? 'rounded-full bg-action-primary px-2.5 py-1 text-xs text-ink-on-primary'
                  : 'rounded-full border border-line px-2.5 py-1 text-xs text-ink-secondary hover:bg-surface-subtle'
              }
            >
              {d < 60 ? t('minutes', { n: d }) : t('hours', { n: d / 60 })}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t('project')} htmlFor="meeting-project">
            <Select
              id="meeting-project"
              value={projectKey}
              disabled={editing || Boolean(fixedProjectKey)}
              onChange={(e) => setProjectKey(e.target.value)}
            >
              <option value="">{t('noProject')}</option>
              {(projects ?? []).map((p) => (
                <option key={p.id} value={p.key}>
                  {p.key} — {p.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField
            label={t('repeat')}
            htmlFor="meeting-repeat"
            hint={meeting?.series ? t('repeatFromHere') : undefined}
          >
            <Select id="meeting-repeat" value={repeatWeeks} onChange={(e) => setRepeatWeeks(Number(e.target.value))}>
              {repeatOptions.map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? t('repeatNone') : t('repeatWeekly', { count: n + 1 })}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t('location')} htmlFor="meeting-location">
            <Input
              id="meeting-location"
              maxLength={300}
              value={location}
              placeholder={t('locationPlaceholder')}
              onChange={(e) => setLocation(e.target.value)}
            />
          </FormField>
          <FormField label={t('onlineUrl')} htmlFor="meeting-url">
            <Input
              id="meeting-url"
              type="url"
              inputMode="url"
              maxLength={1000}
              value={onlineUrl}
              placeholder="https://meet.google.com/…"
              onChange={(e) => setOnlineUrl(e.target.value)}
            />
          </FormField>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink-primary">
            {t('attendees')} <span className="font-normal text-ink-muted">({attendeeIds.size + 1})</span>
          </legend>
          <Input
            aria-label={t('searchPeople')}
            placeholder={t('searchPeople')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ul className="max-h-48 overflow-y-auto rounded-md border border-line">
            {shown.map((m) => (
              <li key={m.userId}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-surface-subtle">
                  <input
                    type="checkbox"
                    checked={attendeeIds.has(m.userId)}
                    onChange={() => toggle(m.userId)}
                    className="h-4 w-4"
                  />
                  <UserAvatar userId={m.userId} name={m.user!.fullName} size="sm" className="h-6 w-6" />
                  <span className="min-w-0 flex-1 truncate text-ink-primary">{m.user!.fullName}</span>
                  <span className="hidden truncate text-xs text-ink-muted sm:inline">{m.user!.email}</span>
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-2 text-sm text-ink-muted">{t('noPeople')}</li>}
          </ul>
          <p className="text-xs text-ink-muted">{t('organizerIncluded')}</p>
        </fieldset>

        {conflicts.length > 0 && (
          <div role="status" className="rounded-md border border-warning bg-warning-bg px-3 py-2 text-sm">
            <p className="font-medium text-ink-primary">{t('conflictTitle')}</p>
            <ul className="mt-1 list-disc pl-5 text-ink-secondary">
              {conflicts.slice(0, 5).map((c, i) => (
                <li key={i}>{t('conflictItem', { name: c.name, title: c.title })}</li>
              ))}
            </ul>
          </div>
        )}

        <FormField label={t('agenda')} htmlFor="meeting-agenda">
          <textarea
            id="meeting-agenda"
            rows={4}
            maxLength={20_000}
            value={agenda}
            placeholder={t('agendaPlaceholder')}
            onChange={(e) => setAgenda(e.target.value)}
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
        </FormField>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" disabled={pending}>
            {editing ? t('save') : t('submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
