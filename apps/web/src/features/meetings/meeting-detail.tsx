'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ApiError, useDeleteMeeting, useMe, useMeeting, useRespondMeeting, useUpdateMeeting } from '@pmtool/api-client';
import type { MeetingDetailDto, MeetingResponse, MeetingSeriesScope } from '@pmtool/shared-types';
import { Badge, Button, Card, Modal, useToast } from '@pmtool/ui';
import { Link, useRouter } from '../../i18n/navigation';
import { UserAvatar } from '../people/user-avatar';
import { QuickAddTask } from '../tasks/quick-add-task';
import { TaskStatusBadge } from '../tasks/task-badges';
import { formatDate } from '../../lib/date-input';
import { MeetingFormModal } from './meeting-form-modal';
import { SeriesScopeChoice } from './meeting-series-scope';
import { downloadIcs, googleCalendarUrl, localTime } from './meeting-time';

const RESPONSE_VARIANT: Record<MeetingResponse, 'success' | 'danger' | 'neutral'> = {
  ACCEPTED: 'success',
  DECLINED: 'danger',
  PENDING: 'neutral',
};

export function MeetingDetail({ orgSlug, meetingId }: { orgSlug: string; meetingId: string }) {
  const t = useTranslations('meetings');
  const { data: m, isLoading, error } = useMeeting(orgSlug, meetingId);

  if (isLoading) return null;
  if (!m) {
    return (
      <Card className="p-6 text-sm text-ink-secondary">
        <p>{error instanceof ApiError ? error.message : t('detail.notFound')}</p>
        <Link href={`/${orgSlug}/meetings`} className="mt-3 inline-block text-action-primary hover:underline">
          ← {t('detail.back')}
        </Link>
      </Card>
    );
  }
  return <MeetingView orgSlug={orgSlug} m={m} />;
}

function MeetingView({ orgSlug, m }: { orgSlug: string; m: MeetingDetailDto }) {
  const t = useTranslations('meetings');
  const locale = useLocale();
  const toast = useToast();
  const router = useRouter();
  const { data: me } = useMe();
  const status = useUpdateMeeting(orgSlug, m.id);
  const agendaSave = useUpdateMeeting(orgSlug, m.id);
  const minutesSave = useUpdateMeeting(orgSlug, m.id);
  const respond = useRespondMeeting(orgSlug, m.id);
  const del = useDeleteMeeting(orgSlug);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteScope, setDeleteScope] = useState<MeetingSeriesScope>('this');

  const start = new Date(m.startAt);
  const end = new Date(m.endAt);
  const myResponse = m.attendees.find((a) => a.userId === me?.id)?.response;
  const isOrganizer = me?.id === m.organizer.id;
  const counts = {
    ACCEPTED: m.attendees.filter((a) => a.response === 'ACCEPTED').length,
    DECLINED: m.attendees.filter((a) => a.response === 'DECLINED').length,
    PENDING: m.attendees.filter((a) => a.response === 'PENDING').length,
  };
  const pageUrl = typeof window === 'undefined' ? undefined : window.location.href;
  const dateLabel = start.toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const onError = (err: unknown) => toast.error(err instanceof ApiError ? err.message : t('detail.saveError'));
  const setStatus = (s: MeetingDetailDto['status']) => status.mutate({ status: s }, { onError });

  const confirmDelete = () =>
    del.mutate(
      { meetingId: m.id, scope: deleteScope },
      {
        onSuccess: (res) => {
          toast.success(t('detail.deleted', { count: res.deleted }));
          router.push(m.project ? `/${orgSlug}/projects/${m.project.key}/meetings` : `/${orgSlug}/meetings`);
        },
        onError: (err) => {
          setDeleteOpen(false);
          onError(err);
        },
      },
    );

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <div>
        <Link href={`/${orgSlug}/meetings`} className="text-sm text-ink-secondary hover:text-ink-primary">
          ← {t('detail.back')}
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1
              className={`break-words text-xl font-semibold ${m.status === 'CANCELLED' ? 'text-ink-muted line-through' : 'text-ink-primary'}`}
            >
              {m.title}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-secondary">
              <Badge variant={m.status === 'CANCELLED' ? 'danger' : m.status === 'DONE' ? 'success' : 'info'}>
                {t(`status.${m.status}`)}
              </Badge>
              {m.series && (
                <span>
                  ↻ {t('weekly')} · {t('series.position', { index: m.series.index, total: m.series.total })}
                </span>
              )}
              {m.project ? (
                <Link
                  href={`/${orgSlug}/projects/${m.project.key}/meetings`}
                  className="font-medium text-action-primary hover:underline"
                >
                  {m.project.key} — {m.project.name}
                </Link>
              ) : (
                <span>{t('detail.orgWide')}</span>
              )}
            </div>
          </div>
          {(m.canEdit || m.canDelete) && (
            <div className="flex flex-wrap gap-2">
              {m.canEdit && (
                <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                  {t('detail.edit')}
                </Button>
              )}
              {m.canEdit && m.status === 'SCHEDULED' && (
                <Button size="sm" variant="outline" onClick={() => setStatus('DONE')} disabled={status.isPending}>
                  {t('detail.markDone')}
                </Button>
              )}
              {m.canEdit && m.status === 'SCHEDULED' && (
                <Button size="sm" variant="ghost" onClick={() => setStatus('CANCELLED')} disabled={status.isPending}>
                  {t('detail.cancelMeeting')}
                </Button>
              )}
              {m.canEdit && m.status !== 'SCHEDULED' && (
                <Button size="sm" variant="ghost" onClick={() => setStatus('SCHEDULED')} disabled={status.isPending}>
                  {t('detail.reopen')}
                </Button>
              )}
              {m.canDelete && (
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDeleteOpen(true)}>
                  {t('detail.delete')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-4 sm:gap-6">
          <Card className="flex flex-col gap-3 p-4 text-sm sm:p-6">
            <InfoLine icon="🕘" label={t('detail.when')}>
              <span className="font-medium text-ink-primary">
                {localTime(start)}–{localTime(end)}
              </span>{' '}
              <span className="text-ink-secondary">{dateLabel}</span>
            </InfoLine>
            {m.location && (
              <InfoLine icon="📍" label={t('detail.where')}>
                <span className="break-words text-ink-primary">{m.location}</span>
              </InfoLine>
            )}
            {m.onlineUrl && (
              <InfoLine icon="🔗" label={t('detail.online')}>
                <a
                  href={m.onlineUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-action-primary hover:underline"
                >
                  {m.onlineUrl}
                </a>
              </InfoLine>
            )}
            <InfoLine icon="👤" label={t('detail.organizer')}>
              <span className="text-ink-primary">{m.organizer.fullName}</span>
            </InfoLine>
            <div className="flex flex-wrap gap-2 pt-1">
              {m.onlineUrl && m.status === 'SCHEDULED' && (
                <a
                  href={m.onlineUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center rounded-md bg-action-primary px-3 text-xs font-medium text-ink-on-primary hover:bg-action-primary-hover"
                >
                  {t('detail.join')}
                </a>
              )}
              <Button size="sm" variant="outline" onClick={() => downloadIcs(m, pageUrl)}>
                {t('detail.downloadIcs')}
              </Button>
              <a
                href={googleCalendarUrl(m, pageUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center rounded-md border border-line px-3 text-xs text-ink-primary hover:bg-surface-subtle"
              >
                {t('detail.googleCalendar')}
              </a>
            </div>
          </Card>

          <NotesCard
            title={t('detail.agenda')}
            value={m.agenda}
            canEdit={m.canEdit}
            placeholder={t('detail.agendaPlaceholder')}
            empty={t('detail.agendaEmpty')}
            maxLength={20_000}
            mutation={agendaSave}
            onSave={(v) => agendaSave.mutate({ agenda: v || null }, { onError })}
          />
          <NotesCard
            title={t('detail.minutes')}
            value={m.minutes}
            canEdit={m.canEdit}
            placeholder={t('detail.minutesPlaceholder')}
            empty={t('detail.minutesEmpty')}
            maxLength={50_000}
            rows={8}
            mutation={minutesSave}
            onSave={(v) => minutesSave.mutate({ minutes: v || null }, { onError })}
          />
          {m.project && (
            <Link
              href={`/${orgSlug}/projects/${m.project.key}/meeting-notes`}
              className="-mt-2 self-end text-xs text-action-primary hover:underline print:hidden"
            >
              {t('notes.allOfProject', { project: m.project.key })} →
            </Link>
          )}

          <Card className="p-4 sm:p-6">
            <h2 className="text-sm font-semibold text-ink-primary">
              {t('detail.actionItems')} <span className="font-normal text-ink-muted">({m.actionTasks.length})</span>
            </h2>
            {m.project ? (
              <>
                <ul className="mt-2 divide-y divide-line">
                  {m.actionTasks.map((task) => (
                    <li key={task.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                      <TaskStatusBadge status={task.status} />
                      <Link
                        href={`/${orgSlug}/projects/${m.project!.key}/tasks/${task.id}`}
                        className="min-w-0 flex-1 truncate text-ink-primary hover:underline"
                      >
                        <span className="mr-1.5 text-xs text-ink-muted">{task.humanKey}</span>
                        <span className={task.status === 'DONE' ? 'line-through' : undefined}>{task.title}</span>
                      </Link>
                      {task.dueDate && <span className="text-xs text-ink-secondary">{formatDate(task.dueDate)}</span>}
                      {task.assignee && (
                        <UserAvatar userId={task.assignee.id} name={task.assignee.fullName} className="h-6 w-6" />
                      )}
                    </li>
                  ))}
                </ul>
                {m.canEdit && (
                  <QuickAddTask
                    orgSlug={orgSlug}
                    projectKey={m.project.key}
                    meetingId={m.id}
                    placeholder={t('detail.addActionItem')}
                    className="mt-2 border-t border-line pt-2"
                  />
                )}
                {m.actionTasks.length === 0 && !m.canEdit && (
                  <p className="mt-2 text-sm text-ink-muted">{t('detail.noActionItems')}</p>
                )}
              </>
            ) : (
              <p className="mt-2 text-sm text-ink-muted">{t('detail.actionItemsNeedProject')}</p>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-4 sm:gap-6">
          {myResponse && !isOrganizer && m.status === 'SCHEDULED' && (
            <Card className="p-4">
              <p className="text-sm font-medium text-ink-primary">{t('detail.rsvpQuestion')}</p>
              <div className="mt-2 flex gap-2" role="group" aria-label={t('detail.rsvpQuestion')}>
                {(['ACCEPTED', 'DECLINED'] as const).map((r) => (
                  <Button
                    key={r}
                    size="sm"
                    variant={myResponse === r ? (r === 'ACCEPTED' ? 'primary' : 'danger') : 'outline'}
                    aria-pressed={myResponse === r}
                    disabled={respond.isPending}
                    onClick={() => respond.mutate({ response: r }, { onError })}
                    className="flex-1"
                  >
                    {t(`detail.rsvp.${r}`)}
                  </Button>
                ))}
              </div>
            </Card>
          )}

          <Card className="p-4">
            <h2 className="text-sm font-semibold text-ink-primary">
              {t('detail.attendees')} <span className="font-normal text-ink-muted">({m.attendees.length})</span>
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {t('detail.responseSummary', {
                accepted: counts.ACCEPTED,
                declined: counts.DECLINED,
                pending: counts.PENDING,
              })}
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {m.attendees.map((a) => (
                <li key={a.userId} className="flex items-center gap-2 text-sm">
                  <UserAvatar userId={a.userId} name={a.fullName} className="h-7 w-7" />
                  <span className="min-w-0 flex-1 truncate text-ink-primary">
                    {a.fullName}
                    {a.userId === m.organizer.id && (
                      <span className="ml-1 text-xs text-ink-muted">· {t('detail.organizerShort')}</span>
                    )}
                  </span>
                  <Badge variant={RESPONSE_VARIANT[a.response]}>{t(`response.${a.response}`)}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <MeetingFormModal orgSlug={orgSlug} open={editOpen} onClose={() => setEditOpen(false)} meeting={m} />

      <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title={t('detail.deleteTitle')}>
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-ink-secondary">{t('detail.deleteBody', { title: m.title })}</p>
          {m.series && (
            <SeriesScopeChoice meeting={m} value={deleteScope} onChange={setDeleteScope} name="delete-scope" />
          )}
          {m.actionTasks.length > 0 && <p className="text-xs text-ink-muted">{t('detail.deleteKeepsTasks')}</p>}
          <div className="mt-2 flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              {t('form.cancel')}
            </Button>
            <Button variant="danger" onClick={confirmDelete} disabled={del.isPending}>
              {t('detail.delete')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function InfoLine({ icon, label, children }: { icon: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden="true" className="w-5 shrink-0 text-center">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <span className="sr-only">{label}: </span>
        {children}
      </div>
    </div>
  );
}

/**
 * Agenda / minutes: plain text that saves itself — a pause in typing or leaving the box sends it.
 * While someone types, a refetch never overwrites their draft.
 */
export function NotesCard({
  id: idProp,
  title,
  value,
  canEdit,
  placeholder,
  empty,
  maxLength,
  rows = 5,
  mutation,
  onSave,
}: {
  /** Needed when several cards with the same title share a page. */
  id?: string;
  title: string;
  value: string | null;
  canEdit: boolean;
  placeholder: string;
  empty: string;
  maxLength: number;
  rows?: number;
  mutation: { isPending: boolean; isSuccess: boolean };
  onSave: (value: string) => void;
}) {
  const t = useTranslations('meetings.detail');
  const [draft, setDraft] = useState(value ?? '');
  const [focused, setFocused] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const lastSent = useRef(value ?? '');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasPending = useRef(false);

  // Take in someone else's change only when the server value itself changes, and never mid-typing.
  const prevValue = useRef(value);
  useEffect(() => {
    if (value === prevValue.current) return;
    prevValue.current = value;
    if (!focused) {
      setDraft(value ?? '');
      lastSent.current = value ?? '';
    }
  }, [value, focused]);

  useEffect(() => {
    if (mutation.isPending) wasPending.current = true;
    else if (wasPending.current) {
      wasPending.current = false;
      if (mutation.isSuccess) {
        setShowSaved(true);
        const id = setTimeout(() => setShowSaved(false), 1500);
        return () => clearTimeout(id);
      }
    }
  }, [mutation.isPending, mutation.isSuccess]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const flush = (v: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (v === lastSent.current) return;
    lastSent.current = v;
    onSave(v);
  };

  const id = idProp ?? `notes-${title.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink-primary">
          <label htmlFor={canEdit ? id : undefined}>{title}</label>
        </h2>
        <span role="status" className="text-xs text-ink-muted">
          {mutation.isPending ? t('saving') : showSaved ? `✓ ${t('saved')}` : ''}
        </span>
      </div>
      {canEdit ? (
        <textarea
          id={id}
          rows={rows}
          maxLength={maxLength}
          value={draft}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            const v = e.target.value;
            setDraft(v);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => flush(v), 1200);
          }}
          onBlur={() => {
            setFocused(false);
            flush(draft);
          }}
          className="mt-2 w-full resize-y rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
      ) : value ? (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-primary">{value}</p>
      ) : (
        <p className="mt-2 text-sm text-ink-muted">{empty}</p>
      )}
    </Card>
  );
}
