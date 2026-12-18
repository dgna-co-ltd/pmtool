'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ApiError,
  useAddProgramProject,
  useDeleteProgram,
  useProgram,
  useProjects,
  useRemoveProgramProject,
} from '@pmtool/api-client';
import type { ProgramDetailDto, ProgramProjectDto } from '@pmtool/shared-types';
import {
  Badge,
  Button,
  Card,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '@pmtool/ui';
import { Link, useRouter } from '../../i18n/navigation';
import { formatDate } from '../../lib/date-input';
import { usePermissions } from '../projects/use-permissions';
import { CreateProjectModal } from '../projects/create-project-modal';
import { BackHomeLinksWidget } from '../shell/back-home-links-widget';
import { TaskPriorityBadge } from '../tasks/task-badges';
import { ProgramFormModal } from './program-form-modal';
import { PROGRAM_STATUS_VARIANT, ProgressBar, programPeriod } from './program-list';

const DAY = 86_400_000;

function Stat({ label, value, alert }: { label: string; value: React.ReactNode; alert?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-ink-secondary">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${alert ? 'text-danger' : 'text-ink-primary'}`}>{value}</p>
    </Card>
  );
}

/** One bar per project across the program's span, with a line for today. */
function Timeline({ orgSlug, program }: { orgSlug: string; program: ProgramDetailDto }) {
  const t = useTranslations('programs.detail');
  const dated = program.projects.filter((p) => p.startDate || p.targetEndDate);
  if (dated.length === 0) return null;
  const times = [...dated.flatMap((p) => [p.startDate, p.targetEndDate]), program.startDate, program.targetEndDate]
    .filter((d): d is string => Boolean(d))
    .map((d) => new Date(d).getTime());
  const min = Math.min(...times);
  const max = Math.max(...times, min + DAY);
  const pos = (iso: string) => ((new Date(iso).getTime() - min) / (max - min)) * 100;
  const now = Date.now();
  const todayPos = now >= min && now <= max ? ((now - min) / (max - min)) * 100 : null;

  return (
    <Card className="p-4">
      <div className="mb-3 flex justify-between text-sm">
        <h2 className="font-semibold text-ink-primary">{t('timeline')}</h2>
        <span className="text-xs text-ink-muted">
          {formatDate(new Date(min).toISOString())} → {formatDate(new Date(max).toISOString())}
        </span>
      </div>
      <ul className="flex flex-col gap-2">
        {program.projects.map((p) => {
          const start = p.startDate ?? p.targetEndDate;
          const end = p.targetEndDate ?? p.startDate;
          const left = start ? pos(start) : 0;
          const width = start && end ? Math.max(pos(end) - left, 1) : 0;
          return (
            <li key={p.id} className="grid grid-cols-[6rem_1fr] items-center gap-3 sm:grid-cols-[10rem_1fr]">
              <Link
                href={`/${orgSlug}/projects/${p.key}/dashboard`}
                className="truncate text-xs text-ink-primary hover:underline"
                title={p.name}
              >
                <span className="font-mono text-ink-muted">{p.key}</span> {p.name}
              </Link>
              <div className="relative h-5 rounded bg-surface-subtle">
                {todayPos !== null && (
                  <div
                    className="absolute inset-y-0 w-px bg-danger"
                    style={{ left: `${todayPos}%` }}
                    aria-hidden="true"
                  />
                )}
                {start ? (
                  <div
                    className={`absolute inset-y-0.5 overflow-hidden rounded ${p.late ? 'bg-danger/30' : 'bg-action-primary/25'}`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    title={`${formatDate(p.startDate)} → ${formatDate(p.targetEndDate)} · ${p.completionPercent}%`}
                  >
                    <div
                      className={`h-full ${p.late ? 'bg-danger' : 'bg-action-primary'}`}
                      style={{ width: `${p.completionPercent}%` }}
                    />
                  </div>
                ) : (
                  <span className="px-2 text-xs leading-5 text-ink-muted">{t('noDates')}</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {todayPos !== null && (
        <p className="mt-2 flex items-center gap-1 text-xs text-ink-muted">
          <span className="inline-block h-3 w-px bg-danger" aria-hidden="true" /> {t('today')}
        </p>
      )}
    </Card>
  );
}

function ProjectRow({
  orgSlug,
  project: p,
  canManage,
  onRemove,
}: {
  orgSlug: string;
  project: ProgramProjectDto;
  canManage: boolean;
  onRemove: () => void;
}) {
  const t = useTranslations('programs.detail');
  const tStatus = useTranslations('projects.status');
  return (
    <TableRow>
      <TableCell>
        <Link href={`/${orgSlug}/projects/${p.key}/dashboard`} className="hover:underline">
          <span className="font-mono text-xs font-semibold text-ink-muted">{p.key}</span>{' '}
          <span className="text-ink-primary">{p.name}</span>
        </Link>
      </TableCell>
      <TableCell>
        <Badge variant={PROGRAM_STATUS_VARIANT[p.status]}>{tStatus(p.status)}</Badge>
      </TableCell>
      <TableCell>
        <TaskPriorityBadge priority={p.priority} />
      </TableCell>
      <TableCell className="min-w-[8rem]">
        <div className="flex items-center gap-2">
          <ProgressBar percent={p.completionPercent} label={`${t('colProgress')} ${p.key}`} />
          <span className="w-10 text-right text-xs text-ink-secondary">{p.completionPercent}%</span>
        </div>
        <span className="text-xs text-ink-muted">
          {p.doneTasks}/{p.totalTasks}
        </span>
      </TableCell>
      <TableCell className={p.overdueTasks > 0 ? 'font-medium text-danger' : 'text-ink-secondary'}>
        {p.overdueTasks}
      </TableCell>
      <TableCell className="text-ink-secondary">
        {p.openRisks}/{p.openIssues}
      </TableCell>
      <TableCell>
        <span className={p.late ? 'font-medium text-danger' : 'text-ink-secondary'}>{formatDate(p.targetEndDate)}</span>
        {p.late && (
          <Badge variant="danger" className="ml-1">
            {t('late')}
          </Badge>
        )}
      </TableCell>
      <TableCell className="text-xs text-ink-secondary">
        {p.nextMilestone ? (
          <>
            <span className="text-ink-primary">{p.nextMilestone.title}</span>
            <br />
            {formatDate(p.nextMilestone.dueDate)}
          </>
        ) : (
          '—'
        )}
      </TableCell>
      {canManage && (
        <TableCell>
          <Button variant="ghost" aria-label={t('removeLabel', { name: p.name })} onClick={onRemove}>
            {t('remove')}
          </Button>
        </TableCell>
      )}
    </TableRow>
  );
}

export function ProgramDetail({ orgSlug, programKey }: { orgSlug: string; programKey: string }) {
  const t = useTranslations('programs');
  const tStatus = useTranslations('projects.status');
  const router = useRouter();
  const { data: program, isLoading, isError } = useProgram(orgSlug, programKey);
  const { data: allProjects } = useProjects(orgSlug);
  const { canManage: canCreateProjects } = usePermissions(orgSlug);
  const addProject = useAddProgramProject(orgSlug, programKey);
  const removeProject = useRemoveProgramProject(orgSlug, programKey);
  const deleteProgram = useDeleteProgram(orgSlug, programKey);
  const [editOpen, setEditOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [toAdd, setToAdd] = useState('');

  if (isLoading) return null;
  if (isError || !program) {
    return <p className="text-sm text-ink-secondary">{t('detail.notFound')}</p>;
  }

  const r = program.rollup;
  const period = programPeriod(program);
  const candidates = (allProjects ?? []).filter((p) => p.programId !== program.id);
  const error = [addProject, removeProject, deleteProgram].find((m) => m.isError)?.error;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <BackHomeLinksWidget homeHref={`/${orgSlug}/dashboard`} className="mb-3 print:hidden" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-xs font-semibold text-ink-muted">{program.key}</span>
              <h1 className="text-lg font-semibold text-ink-primary">{program.name}</h1>
              <Badge variant={PROGRAM_STATUS_VARIANT[program.status]}>{tStatus(program.status)}</Badge>
              <TaskPriorityBadge priority={program.priority} />
            </div>
            <p className="mt-1 text-sm text-ink-secondary">
              {t('detail.manager')}: {program.manager?.fullName ?? t('list.noManager')}
              {(period.start || period.end) && (
                <>
                  {' · '}
                  {t('detail.period')}: {formatDate(period.start)} → {formatDate(period.end)}
                  {period.derived && <span className="text-ink-muted"> {t('detail.fromProjects')}</span>}
                </>
              )}
            </p>
            {program.description && (
              <p className="mt-2 max-w-3xl whitespace-pre-line text-sm text-ink-primary">{program.description}</p>
            )}
          </div>
          {program.canManage && (
            <div className="flex gap-2 print:hidden">
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                {t('detail.edit')}
              </Button>
              {canCreateProjects && (
                <Button
                  variant="ghost"
                  disabled={deleteProgram.isPending}
                  onClick={() => {
                    if (!window.confirm(t('detail.deleteConfirm', { name: program.name }))) return;
                    deleteProgram.mutate(undefined, { onSuccess: () => router.push(`/${orgSlug}/programs`) });
                  }}
                >
                  {t('detail.delete')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={t('stats.progress')}
          value={
            <>
              {r.completionPercent}%
              <span className="block text-xs font-normal text-ink-secondary">
                {t('stats.tasks', { done: r.doneTasks, total: r.totalTasks })}
              </span>
            </>
          }
        />
        <Stat label={t('stats.projects')} value={r.projectCount} />
        <Stat label={t('stats.overdueLabel')} value={r.overdueTasks} alert={r.overdueTasks > 0} />
        <Stat label={t('stats.lateLabel')} value={`${r.lateProjects}/${r.projectCount}`} alert={r.lateProjects > 0} />
      </div>

      <Timeline orgSlug={orgSlug} program={program} />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="text-sm font-semibold text-ink-primary">
            {t('detail.projectsTitle', { count: program.projects.length })}
          </h2>
          {program.canManage && (
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {candidates.length > 0 && (
                <>
                  <Select
                    aria-label={t('detail.addLabel')}
                    value={toAdd}
                    onChange={(e) => setToAdd(e.target.value)}
                    className="w-56"
                  >
                    <option value="">{t('detail.addPlaceholder')}</option>
                    {candidates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.key} — {p.name}
                      </option>
                    ))}
                  </Select>
                  <Button
                    variant="secondary"
                    disabled={!toAdd || addProject.isPending}
                    onClick={() => addProject.mutate(toAdd, { onSuccess: () => setToAdd('') })}
                  >
                    {t('detail.add')}
                  </Button>
                </>
              )}
              {canCreateProjects && <Button onClick={() => setNewProjectOpen(true)}>{t('detail.newProject')}</Button>}
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="px-4 pb-3 text-sm text-danger">
            {error instanceof ApiError ? error.message : t('form.error')}
          </p>
        )}
        {program.projects.length === 0 ? (
          <p className="px-4 pb-6 text-sm text-ink-secondary">{t('detail.noProjects')}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>{t('detail.colProject')}</TableHeaderCell>
                  <TableHeaderCell>{t('detail.colStatus')}</TableHeaderCell>
                  <TableHeaderCell>{t('detail.colPriority')}</TableHeaderCell>
                  <TableHeaderCell>{t('detail.colProgress')}</TableHeaderCell>
                  <TableHeaderCell>{t('detail.colOverdue')}</TableHeaderCell>
                  <TableHeaderCell>{t('detail.colRisks')}</TableHeaderCell>
                  <TableHeaderCell>{t('detail.colEnd')}</TableHeaderCell>
                  <TableHeaderCell>{t('detail.colMilestone')}</TableHeaderCell>
                  {program.canManage && <TableHeaderCell className="print:hidden" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {program.projects.map((p) => (
                  <ProjectRow
                    key={p.id}
                    orgSlug={orgSlug}
                    project={p}
                    canManage={program.canManage}
                    onRemove={() => {
                      if (window.confirm(t('detail.removeConfirm', { name: p.name }))) removeProject.mutate(p.id);
                    }}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-ink-primary">{t('detail.overdueTitle')}</h2>
        {program.overdueTasks.length === 0 ? (
          <p className="text-sm text-ink-secondary">{t('detail.noOverdue')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {program.overdueTasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-baseline gap-2 text-sm">
                <Link
                  href={`/${orgSlug}/projects/${task.projectKey}/tasks/${task.id}`}
                  className="font-mono text-xs text-ink-muted hover:underline"
                >
                  {task.humanKey}
                </Link>
                <span className="text-ink-primary">{task.title}</span>
                <span className="text-xs text-danger">{formatDate(task.dueDate)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ProgramFormModal orgSlug={orgSlug} open={editOpen} onClose={() => setEditOpen(false)} program={program} />
      <CreateProjectModal
        orgSlug={orgSlug}
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        programId={program.id}
      />
    </div>
  );
}
