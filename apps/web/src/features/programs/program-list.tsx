'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { usePrograms } from '@pmtool/api-client';
import type { ProgramDto } from '@pmtool/shared-types';
import { Badge, Button, Card } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { formatDate } from '../../lib/date-input';
import { usePermissions } from '../projects/use-permissions';
import { TaskPriorityBadge } from '../tasks/task-badges';
import { ProgramFormModal } from './program-form-modal';

export const PROGRAM_STATUS_VARIANT = {
  PLANNING: 'neutral',
  ACTIVE: 'success',
  ON_HOLD: 'warning',
  COMPLETED: 'info',
  ARCHIVED: 'neutral',
} as const;

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle"
    >
      <div className="h-full rounded-full bg-action-primary" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** The program's own dates, or else the span of its projects. */
export function programPeriod(p: ProgramDto): { start: string | null; end: string | null; derived: boolean } {
  const start = p.startDate ?? p.rollup.earliestStart;
  const end = p.targetEndDate ?? p.rollup.latestEnd;
  return { start, end, derived: !p.startDate && !p.targetEndDate && Boolean(start || end) };
}

function ProgramCard({ orgSlug, program }: { orgSlug: string; program: ProgramDto }) {
  const t = useTranslations('programs');
  const tStatus = useTranslations('projects.status');
  const r = program.rollup;
  const period = programPeriod(program);
  const alerts = [
    r.overdueTasks > 0 && t('stats.overdue', { count: r.overdueTasks }),
    r.lateProjects > 0 && t('stats.late', { count: r.lateProjects }),
    r.openRisks > 0 && t('stats.risks', { count: r.openRisks }),
    r.openIssues > 0 && t('stats.issues', { count: r.openIssues }),
  ].filter(Boolean) as string[];

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="font-mono text-xs font-semibold text-ink-muted">{program.key}</span>
          <h2 className="truncate text-base font-semibold text-ink-primary">
            <Link href={`/${orgSlug}/programs/${program.key}`} className="hover:underline">
              {program.name}
            </Link>
          </h2>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge variant={PROGRAM_STATUS_VARIANT[program.status]}>{tStatus(program.status)}</Badge>
          <TaskPriorityBadge priority={program.priority} />
        </div>
      </div>
      {program.description && <p className="line-clamp-2 text-sm text-ink-secondary">{program.description}</p>}
      <div>
        <div className="mb-1 flex justify-between text-xs text-ink-secondary">
          <span>{t('list.projects', { count: r.projectCount })}</span>
          <span>
            {t('stats.tasks', { done: r.doneTasks, total: r.totalTasks })} · {r.completionPercent}%
          </span>
        </div>
        <ProgressBar percent={r.completionPercent} label={`${t('stats.progress')} ${program.name}`} />
      </div>
      {alerts.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {alerts.map((a) => (
            <li key={a} className="rounded-full bg-danger-bg px-2 py-0.5 text-xs text-danger">
              {a}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-wrap justify-between gap-2 text-xs text-ink-muted">
        <span>{program.manager ? t('list.managedBy', { name: program.manager.fullName }) : t('list.noManager')}</span>
        {(period.start || period.end) && (
          <span>
            {formatDate(period.start)} → {formatDate(period.end)}
          </span>
        )}
      </div>
    </Card>
  );
}

export function ProgramList({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('programs.list');
  const { data: programs, isLoading } = usePrograms(orgSlug);
  const { canManage } = usePermissions(orgSlug);
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-ink-primary">{t('title')}</h1>
          <p className="text-sm text-ink-secondary">{t('subtitle')}</p>
        </div>
        {canManage && <Button onClick={() => setCreateOpen(true)}>{t('create')}</Button>}
      </div>

      {isLoading ? null : programs && programs.length > 0 ? (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {programs.map((p) => (
            <ProgramCard key={p.id} orgSlug={orgSlug} program={p} />
          ))}
        </div>
      ) : (
        <Card className="mt-6">
          <p className="p-6 text-sm text-ink-secondary">{t('empty')}</p>
        </Card>
      )}

      <ProgramFormModal orgSlug={orgSlug} open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
