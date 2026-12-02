'use client';

import { useTranslations } from 'next-intl';
import type { MeetingDetailDto, MeetingSeriesScope } from '@pmtool/shared-types';

/**
 * The choices that mean something for this occurrence, as in Google Calendar. From the first occurrence
 * "this and following" is the same as "all", and from the last one it is the same as "this", so those
 * duplicates are left out — unless `onlyFollowing` (changing how often it repeats), which needs "following".
 */
export function seriesScopes(
  m: Pick<MeetingDetailDto, 'series' | 'followingCount'>,
  onlyFollowing = false,
): MeetingSeriesScope[] {
  if (!m.series) return ['this'];
  if (onlyFollowing) return ['following'];
  const out: MeetingSeriesScope[] = ['this'];
  if (m.series.index > 1 && m.followingCount > 0) out.push('following');
  out.push('all');
  return out;
}

/** Radio buttons: only this meeting / this and the following ones / every meeting of the series. */
export function SeriesScopeChoice({
  meeting,
  value,
  onChange,
  name,
  onlyFollowing = false,
}: {
  meeting: Pick<MeetingDetailDto, 'series' | 'followingCount'>;
  value: MeetingSeriesScope;
  onChange: (scope: MeetingSeriesScope) => void;
  name: string;
  onlyFollowing?: boolean;
}) {
  const t = useTranslations('meetings.series');
  const scopes = seriesScopes(meeting, onlyFollowing);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">{t('legend')}</legend>
      {scopes.map((s) => (
        <label key={s} className="flex cursor-pointer items-center gap-2 text-sm text-ink-primary">
          <input type="radio" name={name} checked={value === s} onChange={() => onChange(s)} className="h-4 w-4" />
          {s === 'this'
            ? t('this')
            : s === 'following'
              ? t('following', { count: meeting.followingCount })
              : t('all', { count: meeting.series?.total ?? 1 })}
        </label>
      ))}
    </fieldset>
  );
}
