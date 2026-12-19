'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useMeetings } from '@pmtool/api-client';
import type { ListMeetingsQuery, MeetingDto } from '@pmtool/shared-types';
import { Button, Card, cn } from '@pmtool/ui';
import { Link, usePathname, useRouter } from '../../i18n/navigation';
import { usePermissions } from '../projects/use-permissions';
import { MeetingFormModal } from './meeting-form-modal';
import { MeetingRow } from './meeting-row';
import { MonthView, WeekView } from './meeting-calendar';
import { addDays, localDateKey, monthGridDays, parseDateKey, startOfLocalDay, startOfWeek } from './meeting-time';

type Tab = 'upcoming' | 'past';
const VIEWS = ['list', 'week', 'month'] as const;
type View = (typeof VIEWS)[number];
const VIEW_STORAGE_KEY = 'pmtool:meetings-view';

function isView(v: string | null): v is View {
  return !!v && (VIEWS as readonly string[]).includes(v);
}

/**
 * Meetings as a day-by-day list, a week grid or a month grid. The view and the day being looked at live
 * in the URL (?view=week&date=2026-12-02), so coming back from a meeting lands on the same week; the last
 * view used is also remembered on this device. On the organization page it defaults to "mine"; on a
 * project page it shows every meeting of that project.
 */
export function MeetingList({ orgSlug, projectKey }: { orgSlug: string; projectKey?: string }) {
  const t = useTranslations('meetings.list');
  const tCal = useTranslations('meetings.calendar');
  const tNotes = useTranslations('meetings.notes');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { canEdit } = usePermissions(orgSlug, projectKey);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [mine, setMine] = useState(!projectKey);
  const [createAt, setCreateAt] = useState<Date | null | undefined>(undefined);

  const viewParam = params.get('view');
  const view: View = isView(viewParam) ? viewParam : 'list';
  const anchor = useMemo(() => parseDateKey(params.get('date')) ?? startOfLocalDay(), [params]);
  const anchorKey = localDateKey(anchor);

  const navigate = (next: { view?: View; date?: Date }) => {
    const q = new URLSearchParams(params.toString());
    const v = next.view ?? view;
    q.set('view', v);
    if (next.date) q.set('date', localDateKey(next.date));
    if (v === 'list') q.delete('date');
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
    if (next.view) {
      try {
        localStorage.setItem(VIEW_STORAGE_KEY, next.view);
      } catch {
        // Private mode or storage full: the view just isn't remembered.
      }
    }
  };

  // No view in the link: reopen the view this device used last.
  useEffect(() => {
    if (isView(viewParam)) return;
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(VIEW_STORAGE_KEY);
    } catch {
      stored = null;
    }
    if (isView(stored) && stored !== 'list') {
      const q = new URLSearchParams(params.toString());
      q.set('view', stored);
      router.replace(`${pathname}?${q.toString()}`, { scroll: false });
    }
    // Only on arrival without a view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewParam]);

  // Fixed for the life of the page so the query key doesn't change on every render.
  const [today] = useState(() => startOfLocalDay().toISOString());
  const range = useMemo(() => {
    if (view === 'week') {
      const start = startOfWeek(anchor);
      return { start, end: addDays(start, 7) };
    }
    if (view === 'month') {
      const days = monthGridDays(anchor);
      return { start: days[0]!, end: addDays(days[41]!, 1) };
    }
    return null;
    // anchorKey stands for anchor's value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, anchorKey]);

  const mineParam = mine ? ('true' as const) : undefined;
  const query: ListMeetingsQuery = range
    ? { from: range.start.toISOString(), to: range.end.toISOString(), order: 'asc', projectKey, mine: mineParam }
    : tab === 'upcoming'
      ? { from: today, order: 'asc', projectKey, mine: mineParam }
      : { to: today, order: 'desc', projectKey, mine: mineParam };
  const { data: meetings, isLoading } = useMeetings(orgSlug, query);

  const groups = useMemo(() => {
    const byDay = new Map<string, MeetingDto[]>();
    for (const m of meetings ?? []) {
      const key = localDateKey(new Date(m.startAt));
      byDay.set(key, [...(byDay.get(key) ?? []), m]);
    }
    return [...byDay.entries()];
  }, [meetings]);

  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-GB', o);

  const dayLabel = (key: string) => {
    const d = new Date(`${key}T00:00:00`);
    const todayKey = localDateKey(new Date());
    const tomorrowKey = localDateKey(new Date(Date.now() + 86_400_000));
    const date = fmt(d, {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    });
    if (key === todayKey) return `${t('today')} · ${date}`;
    if (key === tomorrowKey) return `${t('tomorrow')} · ${date}`;
    return date;
  };

  const rangeLabel = (() => {
    const dm = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (view === 'week' && range) {
      const last = addDays(range.start, 6);
      return `${dm(range.start)} – ${dm(last)}/${last.getFullYear()}`;
    }
    if (view === 'month') {
      return locale === 'vi'
        ? `Tháng ${anchor.getMonth() + 1}/${anchor.getFullYear()}`
        : fmt(anchor, { month: 'long', year: 'numeric' });
    }
    return '';
  })();

  const step = (dir: -1 | 1) => {
    if (view === 'week') return navigate({ date: addDays(anchor, 7 * dir) });
    // A month opens on its 1st — or on today, when that is the month arrived at.
    const first = new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
    const now = new Date();
    const isThisMonth = first.getFullYear() === now.getFullYear() && first.getMonth() === now.getMonth();
    navigate({ date: isThisMonth ? startOfLocalDay(now) : first });
  };

  const onCreateAt = canEdit ? (start: Date) => setCreateAt(start) : undefined;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-ink-primary">{t('title')}</h1>
          <p className="text-sm text-ink-secondary">{projectKey ? t('subtitleProject') : t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {projectKey && (
            <Link
              href={`/${orgSlug}/projects/${projectKey}/meeting-notes`}
              className="inline-flex h-9 items-center rounded-md border border-line px-3 text-sm text-ink-primary hover:bg-surface-subtle"
            >
              📝 {tNotes('title')}
            </Link>
          )}
          {canEdit && <Button onClick={() => setCreateAt(null)}>{t('create')}</Button>}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Segmented
          label={tCal('views')}
          value={view}
          options={VIEWS.map((v) => ({ value: v, label: tCal(`view.${v}`) }))}
          onChange={(v) => navigate({ view: v, date: v === 'list' ? undefined : anchor })}
        />
        {view === 'list' ? (
          <Segmented
            label={t('title')}
            value={tab}
            options={(['upcoming', 'past'] as const).map((k) => ({ value: k, label: t(k) }))}
            onChange={setTab}
          />
        ) : (
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" onClick={() => step(-1)} aria-label={tCal(`prev.${view}`)}>
              ‹
            </Button>
            <Button size="sm" variant="outline" onClick={() => navigate({ date: startOfLocalDay() })}>
              {t('today')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => step(1)} aria-label={tCal(`next.${view}`)}>
              ›
            </Button>
            <span className="ml-1 text-sm font-medium capitalize text-ink-primary" aria-live="polite">
              {rangeLabel}
            </span>
          </div>
        )}
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-ink-secondary">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="h-4 w-4" />
          {t('mineOnly')}
        </label>
      </div>

      <div className="mt-4">
        {view === 'week' && range ? (
          <WeekView
            orgSlug={orgSlug}
            weekStart={range.start}
            meetings={meetings ?? []}
            showProject={!projectKey}
            onCreateAt={onCreateAt}
          />
        ) : view === 'month' ? (
          <MonthView
            orgSlug={orgSlug}
            month={anchor}
            meetings={meetings ?? []}
            showProject={!projectKey}
            selectedKey={anchorKey}
            onSelectDay={(d) => navigate({ date: d })}
            onCreateAt={onCreateAt}
          />
        ) : (
          <div className="flex flex-col gap-4">
            {isLoading ? null : groups.length === 0 ? (
              <Card className="p-6 text-center text-sm text-ink-secondary">
                {tab === 'upcoming' ? t('emptyUpcoming') : t('emptyPast')}
              </Card>
            ) : (
              groups.map(([day, items]) => (
                <section key={day} aria-label={dayLabel(day)}>
                  <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    {dayLabel(day)}
                  </h2>
                  <Card className="divide-y divide-line overflow-hidden p-0">
                    {items.map((m) => (
                      <MeetingRow key={m.id} orgSlug={orgSlug} meeting={m} showProject={!projectKey} />
                    ))}
                  </Card>
                </section>
              ))
            )}
          </div>
        )}
      </div>

      <MeetingFormModal
        orgSlug={orgSlug}
        open={createAt !== undefined}
        onClose={() => setCreateAt(undefined)}
        projectKey={projectKey}
        defaultStart={createAt ?? undefined}
      />
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-md border border-line p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded px-3 py-1 text-sm',
            value === o.value
              ? 'bg-surface-subtle font-medium text-ink-primary'
              : 'text-ink-secondary hover:text-ink-primary',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
