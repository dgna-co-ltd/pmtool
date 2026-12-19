'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ApiError, useMeetings, useUpdateMeeting } from '@pmtool/api-client';
import type { MeetingDto } from '@pmtool/shared-types';
import { Badge, Button, Card, Input, cn, useToast } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { fold } from '../command-palette/filter';
import { UserAvatar } from '../people/user-avatar';
import { usePermissions } from '../projects/use-permissions';
import { NotesCard } from './meeting-detail';
import { MeetingFormModal } from './meeting-form-modal';
import { localDateKey, localTime } from './meeting-time';

const FILTERS = ['all', 'withNotes', 'missing'] as const;
type Filter = (typeof FILTERS)[number];

/**
 * A project's meeting notes: the minutes of every meeting that has started, newest first, written right
 * here or in the meeting itself (it is the same text). Each one links back to the meeting and to its week
 * in the project's calendar.
 */
export function ProjectMeetingNotes({ orgSlug, projectKey }: { orgSlug: string; projectKey: string }) {
  const t = useTranslations('meetings.notes');
  const { canEdit } = usePermissions(orgSlug, projectKey);
  // Fixed for the life of the page so the query key stays the same.
  const [now] = useState(() => new Date().toISOString());
  const { data, isLoading } = useMeetings(orgSlug, { projectKey, to: now, order: 'desc' });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const held = useMemo(() => (data ?? []).filter((m) => m.status !== 'CANCELLED'), [data]);
  const counts = {
    all: held.length,
    withNotes: held.filter((m) => m.minutes?.trim()).length,
    missing: held.filter((m) => !m.minutes?.trim()).length,
  };
  const shown = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return held.filter((m) => {
      const has = Boolean(m.minutes?.trim());
      if (filter === 'withNotes' && !has) return false;
      if (filter === 'missing' && has) return false;
      const text = fold(`${m.title} ${m.minutes ?? ''} ${m.agenda ?? ''}`);
      return words.every((w) => text.includes(w));
    });
  }, [held, filter, query]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-ink-primary">{t('title')}</h1>
          <p className="text-sm text-ink-secondary">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/${orgSlug}/projects/${projectKey}/meetings`}
            className="inline-flex h-9 items-center rounded-md border border-line px-3 text-sm text-ink-primary hover:bg-surface-subtle"
          >
            📅 {t('calendar')}
          </Link>
          {canEdit && <Button onClick={() => setCreateOpen(true)}>{t('create')}</Button>}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label={t('filterLabel')} className="inline-flex rounded-md border border-line p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                'rounded px-3 py-1 text-sm',
                filter === f
                  ? 'bg-surface-subtle font-medium text-ink-primary'
                  : 'text-ink-secondary hover:text-ink-primary',
              )}
            >
              {t(`filter.${f}`)} ({counts[f]})
            </button>
          ))}
        </div>
        <Input
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full sm:ml-auto sm:w-64"
        />
      </div>

      <div className="mt-4 flex flex-col gap-6">
        {isLoading ? null : shown.length === 0 ? (
          <Card className="p-6 text-center text-sm text-ink-secondary">
            {held.length === 0 ? t('empty') : t('noMatch')}
          </Card>
        ) : (
          shown.map((m) => <NoteEntry key={m.id} orgSlug={orgSlug} projectKey={projectKey} meeting={m} />)
        )}
      </div>

      <MeetingFormModal
        orgSlug={orgSlug}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        projectKey={projectKey}
      />
    </div>
  );
}

function NoteEntry({ orgSlug, projectKey, meeting: m }: { orgSlug: string; projectKey: string; meeting: MeetingDto }) {
  const t = useTranslations('meetings');
  const locale = useLocale();
  const toast = useToast();
  const save = useUpdateMeeting(orgSlug, m.id);
  const start = new Date(m.startAt);
  const date = start.toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const came = m.attendees.filter((a) => a.response !== 'DECLINED');
  const missing = !m.minutes?.trim();

  return (
    <article aria-label={m.title} className="flex flex-col gap-2">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
          {date} · {localTime(start)}–{localTime(new Date(m.endAt))}
        </span>
        <Link href={`/${orgSlug}/meetings/${m.id}`} className="text-sm font-semibold text-ink-primary hover:underline">
          {m.title}
        </Link>
        {m.status === 'DONE' && <Badge variant="neutral">{t('status.DONE')}</Badge>}
        {missing && <Badge variant="warning">{t('notes.missingBadge')}</Badge>}
        <div className="ml-auto flex items-center gap-3 text-xs">
          {came.length > 0 && (
            <span className="flex -space-x-2" aria-label={t('list.attendeeCount', { count: came.length })}>
              {came.slice(0, 5).map((a) => (
                <UserAvatar
                  key={a.userId}
                  userId={a.userId}
                  name={a.fullName}
                  className="h-6 w-6 ring-2 ring-surface"
                />
              ))}
            </span>
          )}
          {m.actionTaskCount > 0 && (
            <Link href={`/${orgSlug}/meetings/${m.id}`} className="text-ink-secondary hover:underline">
              {t('notes.actionItems', { count: m.actionTaskCount })}
            </Link>
          )}
          <Link
            href={`/${orgSlug}/projects/${projectKey}/meetings?view=week&date=${localDateKey(start)}`}
            className="text-action-primary hover:underline"
          >
            {t('notes.onCalendar')}
          </Link>
        </div>
      </header>
      <NotesCard
        id={`minutes-${m.id}`}
        title={t('detail.minutes')}
        value={m.minutes}
        canEdit={m.canEdit}
        placeholder={t('detail.minutesPlaceholder')}
        empty={t('detail.minutesEmpty')}
        maxLength={50_000}
        rows={m.minutes && m.minutes.length > 300 ? 8 : 4}
        mutation={save}
        onSave={(v) =>
          save.mutate(
            { minutes: v || null },
            { onError: (err) => toast.error(err instanceof ApiError ? err.message : t('detail.saveError')) },
          )
        }
      />
    </article>
  );
}
