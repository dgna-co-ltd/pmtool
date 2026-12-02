'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMe } from '@pmtool/api-client';
import type { MeetingDto } from '@pmtool/shared-types';
import { Button, Card, cn } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { MeetingRow } from './meeting-row';
import { addDays, layoutDay, localDateKey, localTime, monthGridDays, nextWholeHour, startOfLocalDay } from './meeting-time';

const HOUR_PX = 48;
const DEFAULT_FIRST_HOUR = 7;
const DEFAULT_LAST_HOUR = 20;

function intlLocale(locale: string) {
  return locale === 'vi' ? 'vi-VN' : 'en-GB';
}

/** Meetings keyed by the local day they start on. */
function byStartDay(meetings: MeetingDto[]): Map<string, MeetingDto[]> {
  const map = new Map<string, MeetingDto[]>();
  for (const m of meetings) {
    const key = localDateKey(new Date(m.startAt));
    map.set(key, [...(map.get(key) ?? []), m]);
  }
  return map;
}

/** Ticks every minute so "now" lines and live badges stay current. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** A sensible start for a meeting created on a given day: the next whole hour today, 9:00 otherwise. */
export function defaultStartOn(day: Date): Date {
  const next = nextWholeHour();
  if (localDateKey(day) === localDateKey(new Date()) && next.getHours() > 0) return next;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9);
}

function blockTone(m: MeetingDto, declinedByMe: boolean): string {
  if (m.status === 'CANCELLED') return 'border-line bg-surface-subtle text-ink-muted line-through';
  if (m.status === 'DONE') return 'border-success bg-success-bg text-ink-primary';
  if (declinedByMe) return 'border-line bg-surface text-ink-muted';
  return 'border-info bg-info-bg text-ink-primary';
}

// ---------------------------------------------------------------------------
// Week
// ---------------------------------------------------------------------------

/**
 * Seven days, Monday first. On a wide screen it is a time grid (click an empty spot to schedule there);
 * on a phone, where seven columns don't fit, it is the week's days one under the other.
 */
export function WeekView({
  orgSlug,
  weekStart,
  meetings,
  showProject,
  onCreateAt,
}: {
  orgSlug: string;
  weekStart: Date;
  meetings: MeetingDto[];
  showProject: boolean;
  /** Present when the viewer may schedule meetings. */
  onCreateAt?: (start: Date) => void;
}) {
  const t = useTranslations('meetings');
  const locale = useLocale();
  const now = useNow();
  const { data: me } = useMe();
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const byDay = useMemo(() => byStartDay(meetings), [meetings]);
  const todayKey = localDateKey(now);

  // Widen the default 7:00–20:00 window to fit any early or late meeting of the week.
  const [firstHour, lastHour] = useMemo(() => {
    let first = DEFAULT_FIRST_HOUR;
    let last = DEFAULT_LAST_HOUR;
    for (const m of meetings) {
      const s = new Date(m.startAt);
      const e = new Date(m.endAt);
      first = Math.min(first, s.getHours());
      const sameDay = localDateKey(s) === localDateKey(e);
      last = Math.max(last, sameDay ? Math.ceil(e.getHours() + e.getMinutes() / 60) : 24);
    }
    return [first, Math.min(24, last)];
  }, [meetings]);
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const gridHeight = hours.length * HOUR_PX;

  const weekdayFmt = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short' });
  const longDayFmt = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'long', day: '2-digit', month: '2-digit' });

  const minutesInto = (d: Date) => (d.getHours() - firstHour) * 60 + d.getMinutes();

  return (
    <>
      {/* Wide screens: time grid. */}
      <Card className="hidden overflow-hidden p-0 sm:block">
        <div className="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] border-b border-line">
          <div />
          {days.map((d) => {
            const isToday = localDateKey(d) === todayKey;
            return (
              <div key={d.toISOString()} className="border-l border-line px-2 py-2 text-center">
                <div className="text-xs uppercase text-ink-muted">{weekdayFmt.format(d)}</div>
                <div
                  className={cn(
                    'mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm',
                    isToday ? 'bg-action-primary font-semibold text-ink-on-primary' : 'text-ink-primary',
                  )}
                >
                  {d.getDate()}
                </div>
              </div>
            );
          })}
        </div>
        <div className="max-h-[70vh] overflow-y-auto">
          <div className="relative grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))]" style={{ height: gridHeight }}>
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 left-[3.25rem] z-[1]">
              {hours.slice(1).map((h, i) => (
                <div key={h} className="absolute inset-x-0 border-t border-line" style={{ top: (i + 1) * HOUR_PX }} />
              ))}
            </div>
            <div className="relative">
              {hours.map((h, i) => (
                <span
                  key={h}
                  className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-ink-muted"
                  style={{ top: i * HOUR_PX }}
                >
                  {i === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
                </span>
              ))}
            </div>
            {days.map((d) => {
              const key = localDateKey(d);
              const layout = layoutDay(byDay.get(key) ?? []);
              const isToday = key === todayKey;
              return (
                <div
                  key={key}
                  data-day={key}
                  className={cn(
                    'relative border-l border-line',
                    isToday && 'bg-surface-subtle/50',
                    onCreateAt && 'cursor-pointer',
                  )}
                  title={onCreateAt ? t('calendar.clickToSchedule') : undefined}
                  onClick={(e) => {
                    if (!onCreateAt || e.target !== e.currentTarget) return;
                    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                    // Snap to the half hour that was clicked.
                    const minutes = Math.floor(y / (HOUR_PX / 2)) * 30 + firstHour * 60;
                    onCreateAt(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, Math.min(minutes, 23 * 60 + 30)));
                  }}
                >
                  {layout.map(({ item: m, column, columns }) => {
                    const s = new Date(m.startAt);
                    const e = new Date(m.endAt);
                    const top = Math.max(0, (minutesInto(s) / 60) * HOUR_PX);
                    const endMin = localDateKey(e) === key ? minutesInto(e) : (24 - firstHour) * 60;
                    const height = Math.max(20, ((endMin - Math.max(0, minutesInto(s))) / 60) * HOUR_PX - 2);
                    const declined = m.attendees.find((a) => a.userId === me?.id)?.response === 'DECLINED';
                    return (
                      <Link
                        key={m.id}
                        href={`/${orgSlug}/meetings/${m.id}`}
                        title={`${localTime(s)}–${localTime(e)} ${m.title}`}
                        className={cn(
                          'absolute z-[2] overflow-hidden rounded border-l-[3px] px-1.5 py-0.5 text-xs leading-tight shadow-sm outline-none hover:z-10 hover:shadow-md focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-focus',
                          blockTone(m, declined),
                        )}
                        style={{
                          top,
                          height,
                          left: `calc(${(column / columns) * 100}% + 2px)`,
                          width: `calc(${100 / columns}% - 4px)`,
                        }}
                      >
                        <span className="block truncate font-medium">{m.title}</span>
                        {height >= 34 && (
                          <span className="block truncate text-[11px] opacity-80">
                            {localTime(s)}–{localTime(e)}
                            {showProject && m.project ? ` · ${m.project.key}` : ''}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                  {isToday && now.getHours() >= firstHour && now.getHours() < lastHour && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-danger"
                      style={{ top: (minutesInto(now) / 60) * HOUR_PX }}
                    >
                      <span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-danger" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {/* Phones: the week's days one under the other. */}
      <div className="flex flex-col gap-3 sm:hidden">
        {days.map((d) => {
          const key = localDateKey(d);
          const items = byDay.get(key) ?? [];
          return (
            <section key={key} aria-label={longDayFmt.format(d)}>
              <div className="mb-1 flex items-center justify-between">
                <h2
                  className={cn(
                    'text-xs font-semibold uppercase tracking-wide',
                    key === todayKey ? 'text-action-primary' : 'text-ink-muted',
                  )}
                >
                  {longDayFmt.format(d)}
                </h2>
                {onCreateAt && (
                  <button
                    type="button"
                    onClick={() => onCreateAt(defaultStartOn(d))}
                    aria-label={t('calendar.scheduleOn', { day: longDayFmt.format(d) })}
                    className="flex h-7 w-7 items-center justify-center rounded text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
                  >
                    +
                  </button>
                )}
              </div>
              {items.length > 0 ? (
                <Card className="divide-y divide-line overflow-hidden p-0">
                  {items.map((m) => (
                    <MeetingRow key={m.id} orgSlug={orgSlug} meeting={m} showProject={showProject} />
                  ))}
                </Card>
              ) : (
                <p className="px-1 text-xs text-ink-muted">{t('calendar.noMeetingsDay')}</p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Month
// ---------------------------------------------------------------------------

const MAX_CHIPS = 3;

/**
 * Six weeks around a month. Wide screens show each day's first meetings in the cell; phones show dots.
 * Picking a day lists its meetings under the grid (and offers to schedule one that day).
 */
export function MonthView({
  orgSlug,
  month,
  meetings,
  showProject,
  selectedKey,
  onSelectDay,
  onCreateAt,
}: {
  orgSlug: string;
  /** Any day of the month to show. */
  month: Date;
  meetings: MeetingDto[];
  showProject: boolean;
  selectedKey: string;
  onSelectDay: (day: Date) => void;
  onCreateAt?: (start: Date) => void;
}) {
  const t = useTranslations('meetings');
  const locale = useLocale();
  const now = useNow();
  const { data: me } = useMe();
  const days = useMemo(() => monthGridDays(month), [month]);
  const byDay = useMemo(() => byStartDay(meetings), [meetings]);
  const todayKey = localDateKey(now);
  const weekdayFmt = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short' });
  const longDayFmt = new Intl.DateTimeFormat(intlLocale(locale), {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const selectedDay = days.find((d) => localDateKey(d) === selectedKey) ?? startOfLocalDay(month);
  const selectedItems = byDay.get(localDateKey(selectedDay)) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Card className="overflow-hidden p-0">
        <div className="grid grid-cols-7 border-b border-line">
          {days.slice(0, 7).map((d) => (
            <div key={d.getDay()} className="py-2 text-center text-xs uppercase text-ink-muted">
              {weekdayFmt.format(d)}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7" role="grid" aria-label={t('calendar.monthGrid')}>
          {days.map((d, i) => {
            const key = localDateKey(d);
            const items = byDay.get(key) ?? [];
            const inMonth = d.getMonth() === month.getMonth();
            const isToday = key === todayKey;
            const selected = key === localDateKey(selectedDay);
            return (
              <div
                key={key}
                role="gridcell"
                aria-selected={selected}
                onClick={() => onSelectDay(d)}
                className={cn(
                  'flex min-h-[3.25rem] cursor-pointer flex-col gap-0.5 border-line p-1 sm:min-h-[6.5rem] sm:p-1.5',
                  i % 7 !== 0 && 'border-l',
                  i >= 7 && 'border-t',
                  !inMonth && 'bg-surface-subtle/60',
                  selected && 'ring-2 ring-inset ring-action-primary',
                )}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectDay(d);
                  }}
                  aria-label={t('calendar.dayWithCount', { day: longDayFmt.format(d), count: items.length })}
                  aria-pressed={selected}
                  className={cn(
                    'flex h-6 w-6 items-center justify-center self-center rounded-full text-xs outline-none focus-visible:ring-2 focus-visible:ring-focus sm:self-start',
                    isToday
                      ? 'bg-action-primary font-semibold text-ink-on-primary'
                      : inMonth
                        ? 'text-ink-primary'
                        : 'text-ink-muted',
                  )}
                >
                  {d.getDate()}
                </button>
                {/* Phones: one dot per meeting (up to three). */}
                {items.length > 0 && (
                  <div className="flex justify-center gap-0.5 sm:hidden" aria-hidden="true">
                    {items.slice(0, 3).map((m) => (
                      <span
                        key={m.id}
                        className={cn(
                          'h-1.5 w-1.5 rounded-full',
                          m.status === 'CANCELLED' ? 'bg-ink-muted' : m.status === 'DONE' ? 'bg-success' : 'bg-info',
                        )}
                      />
                    ))}
                  </div>
                )}
                {/* Wide screens: the first meetings by name. */}
                <div className="hidden flex-col gap-0.5 sm:flex">
                  {items.slice(0, MAX_CHIPS).map((m) => {
                    const declined = m.attendees.find((a) => a.userId === me?.id)?.response === 'DECLINED';
                    return (
                      <Link
                        key={m.id}
                        href={`/${orgSlug}/meetings/${m.id}`}
                        onClick={(e) => e.stopPropagation()}
                        title={`${localTime(new Date(m.startAt))} ${m.title}`}
                        className={cn(
                          'truncate rounded border-l-2 px-1 py-px text-[11px] leading-snug outline-none hover:shadow-sm focus-visible:ring-2 focus-visible:ring-focus',
                          blockTone(m, declined),
                        )}
                      >
                        <span className="tabular-nums opacity-80">{localTime(new Date(m.startAt))}</span> {m.title}
                      </Link>
                    );
                  })}
                  {items.length > MAX_CHIPS && (
                    <span className="px-1 text-[11px] text-ink-secondary">
                      {t('calendar.more', { count: items.length - MAX_CHIPS })}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <section aria-label={longDayFmt.format(selectedDay)}>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            {longDayFmt.format(selectedDay)}
          </h2>
          {onCreateAt && (
            <Button size="sm" variant="outline" onClick={() => onCreateAt(defaultStartOn(selectedDay))}>
              {t('calendar.scheduleThisDay')}
            </Button>
          )}
        </div>
        {selectedItems.length > 0 ? (
          <Card className="divide-y divide-line overflow-hidden p-0">
            {selectedItems.map((m) => (
              <MeetingRow key={m.id} orgSlug={orgSlug} meeting={m} showProject={showProject} />
            ))}
          </Card>
        ) : (
          <p className="px-1 text-sm text-ink-muted">{t('calendar.noMeetingsDay')}</p>
        )}
      </section>
    </div>
  );
}
