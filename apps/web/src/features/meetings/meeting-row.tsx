'use client';

import { useTranslations } from 'next-intl';
import { useMe } from '@pmtool/api-client';
import type { MeetingDto } from '@pmtool/shared-types';
import { Badge } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { UserAvatar } from '../people/user-avatar';
import { localTime } from './meeting-time';

/** One meeting in a day's list: time, title, status/answer badges, where, and who comes. */
export function MeetingRow({ orgSlug, meeting: m, showProject }: { orgSlug: string; meeting: MeetingDto; showProject: boolean }) {
  const t = useTranslations('meetings');
  const { data: me } = useMe();
  const start = new Date(m.startAt);
  const end = new Date(m.endAt);
  const now = Date.now();
  const live = m.status === 'SCHEDULED' && start.getTime() <= now && now < end.getTime();
  const myResponse = m.attendees.find((a) => a.userId === me?.id)?.response;
  const cancelled = m.status === 'CANCELLED';
  const visible = m.attendees.filter((a) => a.response !== 'DECLINED');

  return (
    <Link
      href={`/${orgSlug}/meetings/${m.id}`}
      className="flex items-start gap-3 px-3 py-3 outline-none hover:bg-surface-subtle focus-visible:bg-surface-subtle sm:items-center sm:px-4"
    >
      <div className="w-[4.5rem] shrink-0 pt-0.5 text-sm tabular-nums sm:w-24 sm:pt-0">
        <span className={cancelled ? 'text-ink-muted line-through' : 'font-medium text-ink-primary'}>
          {localTime(start)}
        </span>
        <span className="block text-xs text-ink-muted sm:inline">
          <span className="hidden sm:inline">–</span>
          {localTime(end)}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-medium ${cancelled ? 'text-ink-muted line-through' : 'text-ink-primary'}`}>
          {m.title}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-secondary">
          {live && <Badge variant="success">{t('status.LIVE')}</Badge>}
          {m.status !== 'SCHEDULED' && <Badge variant={cancelled ? 'danger' : 'neutral'}>{t(`status.${m.status}`)}</Badge>}
          {myResponse === 'PENDING' && m.status === 'SCHEDULED' && (
            <Badge variant="warning">{t('response.needsAnswer')}</Badge>
          )}
          {myResponse === 'DECLINED' && <Badge variant="neutral">{t('response.DECLINED')}</Badge>}
          {showProject && m.project && <span className="font-medium text-ink-secondary">{m.project.key}</span>}
          {m.onlineUrl && <span>{t('online')}</span>}
          {m.location && <span className="max-w-[12rem] truncate">{m.location}</span>}
          {m.seriesId && <span aria-label={t('weekly')}>↻ {t('weekly')}</span>}
        </div>
      </div>
      <div className="hidden shrink-0 -space-x-2 sm:flex" aria-label={t('list.attendeeCount', { count: visible.length })}>
        {visible.slice(0, 4).map((a) => (
          <UserAvatar key={a.userId} userId={a.userId} name={a.fullName} className="h-7 w-7 ring-2 ring-surface" />
        ))}
        {visible.length > 4 && (
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-subtle text-[11px] text-ink-secondary ring-2 ring-surface">
            +{visible.length - 4}
          </span>
        )}
      </div>
      <span className="shrink-0 pt-0.5 text-xs text-ink-muted sm:hidden">{visible.length} 👤</span>
    </Link>
  );
}
