'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useExportTasksCsv, useMe, useOrganizationMembers, useTasks } from '@pmtool/api-client';
import type { TaskSuggestionDto } from '@pmtool/shared-types';
import { TASK_STATUSES } from '@pmtool/shared-types';
import { Button, Card, Input, Select } from '@pmtool/ui';
import { TaskTree, useCollapsedRows } from './task-tree';
import { QuickAddTask } from './quick-add-task';
import { ImportTasksModal } from './import-tasks-modal';
import { downloadFile } from '../../lib/download-json';
import {
  filterTasks,
  groupByStatus,
  hasActiveFilters,
  NO_FILTERS,
  sortTasks,
  type GroupKey,
  type SortKey,
  type TaskFilters,
} from './task-filters';
import { DownloadIcon, SlidersIcon, SparkleIcon, UploadIcon } from './task-list-icons';
import { TimelineGrid, TimelineHeader } from './timeline-grid';
import { computeTimelineScale } from './timeline-scale';
import { NlTaskModal } from '../ai/nl-task-modal';
import { SuggestionsModal } from '../ai/suggestions-modal';
import { usePermissions } from '../projects/use-permissions';

/**
 * `compact`: the Focus (one-page) view. The toolbar sits behind the same Options toggle as the plain list,
 * and each row's assignee/dates/%complete/description become directly editable instead of read-only —
 * the whole point of the one-page view is not having to leave it to make these everyday edits.
 */
export function TaskList({
  orgSlug,
  projectKey,
  compact = false,
}: {
  orgSlug: string;
  projectKey: string;
  compact?: boolean;
}) {
  const t = useTranslations('tasks.list');
  const tStatus = useTranslations('tasks.status');
  const tAi = useTranslations('ai.nlCreate');
  const { data: tasks, isLoading } = useTasks(orgSlug, projectKey);
  const { data: me } = useMe();
  const { data: members } = useOrganizationMembers(orgSlug);
  const { canEdit } = usePermissions(orgSlug, projectKey);
  const quickAdd = useRef<HTMLInputElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const exportCsv = useExportTasksCsv(orgSlug, projectKey);
  const [nlCreateOpen, setNlCreateOpen] = useState(false);
  const [nlSuggestions, setNlSuggestions] = useState<TaskSuggestionDto[] | null>(null);
  const [filters, setFilters] = useState<TaskFilters>(NO_FILTERS);
  const [sort, setSort] = useState<SortKey>('DEFAULT');
  const [group, setGroup] = useState<GroupKey>('NONE');
  const rows = useCollapsedRows(orgSlug, projectKey);
  const [optionsOpen, toggleOptions] = useRememberedToggle('pmtool:task-list-options-open');

  const filtering = hasActiveFilters(filters);
  const filtered = useMemo(
    () => filterTasks(tasks ?? [], filters, me?.id),
    [tasks, filters, me?.id],
  );
  const visible = useMemo(() => sortTasks(filtered.tasks, sort), [filtered.tasks, sort]);
  const groups = useMemo(
    () => (group === 'STATUS' ? groupByStatus(visible) : []),
    [group, visible],
  );
  const parentIds = useMemo(
    () =>
      Array.from(new Set((tasks ?? []).map((x) => x.parentTaskId).filter((x): x is string => !!x))),
    [tasks],
  );

  // People who appear on any task, for the assignee filter.
  const people = useMemo(() => {
    const map = new Map<string, string>();
    for (const task of tasks ?? []) for (const a of task.assignees) map.set(a.id, a.fullName);
    return Array.from(map.entries())
      .filter(([id]) => id !== me?.id)
      .sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  }, [tasks, me?.id]);

  // "n" jumps to the add box from anywhere on the page, like most task tools — ignored while typing.
  useEffect(() => {
    if (!canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'n' || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      )
        return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      quickAdd.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canEdit]);

  const set = <K extends keyof TaskFilters>(key: K, value: TaskFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  // Computed from every task, not just the filtered/sorted view, so the axis doesn't jump around as
  // filters change — same convention as the standalone Gantt tab.
  const scale = useMemo(
    () => (compact ? computeTimelineScale(tasks ?? []) : undefined),
    [compact, tasks],
  );

  const hasTasks = Boolean(tasks && tasks.length > 0);

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink-primary">{t('title')}</h2>
        <div className="flex min-w-0 items-center gap-2">
          {filtering && !optionsOpen && (
            <span className="flex min-w-0 items-center gap-2 text-sm text-ink-secondary">
              <span aria-live="polite" className="truncate">
                {t('matches', { shown: filtered.matchCount, total: tasks?.length ?? 0 })}
              </span>
              <button
                type="button"
                onClick={() => setFilters(NO_FILTERS)}
                className="shrink-0 text-action-primary hover:underline"
              >
                {t('clearFilters')}
              </button>
            </span>
          )}
          <Button
            variant={optionsOpen ? 'outline' : 'ghost'}
            size="sm"
            aria-expanded={optionsOpen}
            aria-controls="task-list-options"
            onClick={() => toggleOptions()}
            className="relative shrink-0 gap-1.5"
          >
            <SlidersIcon />
            <span>{t('options')}</span>
            {filtering && (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 h-2 w-2 rounded-full bg-action-primary"
              />
            )}
          </Button>
        </div>
      </div>

      {optionsOpen && (
        <div id="task-list-options" className="mt-3 flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5"
              disabled={exportCsv.isPending}
              onClick={() =>
                exportCsv.mutate(undefined, {
                  onSuccess: (text) =>
                    downloadFile(
                      `${projectKey}-wbs-${new Date().toISOString().slice(0, 10)}.csv`,
                      text,
                      'text/csv',
                    ),
                })
              }
            >
              <DownloadIcon />
              {t('exportCsv')}
            </Button>
            {canEdit && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setImportOpen(true)}
                >
                  <UploadIcon />
                  {t('importCsv')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setNlCreateOpen(true)}
                >
                  <SparkleIcon />
                  {tAi('trigger')}
                </Button>
              </>
            )}
          </div>

          {hasTasks && (
            <div
              className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
              role="search"
            >
              <Input
                type="search"
                value={filters.query}
                onChange={(e) => set('query', e.target.value)}
                placeholder={t('searchPlaceholder')}
                aria-label={t('searchPlaceholder')}
                className="w-full sm:w-64"
              />
              {/* Two per line on a phone; one wrapping row on wider screens. */}
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <Select
                  aria-label={t('filterStatus')}
                  value={filters.status}
                  onChange={(e) => set('status', e.target.value as TaskFilters['status'])}
                  className="w-full sm:w-auto"
                >
                  <option value="ALL">{t('allStatuses')}</option>
                  {TASK_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {tStatus(s)}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label={t('filterAssignee')}
                  value={filters.assignee}
                  onChange={(e) => set('assignee', e.target.value)}
                  className="w-full sm:w-auto"
                >
                  <option value="ALL">{t('allAssignees')}</option>
                  <option value="ME">{t('mine')}</option>
                  <option value="NONE">{t('unassigned')}</option>
                  {people.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label={t('sortLabel')}
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  className="w-full sm:w-auto"
                >
                  <option value="DEFAULT">{t('sortDefault')}</option>
                  <option value="DUE">{t('sortDue')}</option>
                  <option value="PRIORITY">{t('sortPriority')}</option>
                </Select>
                <Select
                  aria-label={t('groupLabel')}
                  value={group}
                  onChange={(e) => setGroup(e.target.value as GroupKey)}
                  className="w-full sm:w-auto"
                >
                  <option value="NONE">{t('groupNone')}</option>
                  <option value="STATUS">{t('groupStatus')}</option>
                </Select>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-secondary sm:ml-auto">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={filters.hideDone}
                    onChange={(e) => set('hideDone', e.target.checked)}
                    className="h-4 w-4 accent-action-primary"
                  />
                  {t('hideDone')}
                </label>
                {filtering ? (
                  <>
                    <span aria-live="polite">
                      {t('matches', { shown: filtered.matchCount, total: tasks?.length ?? 0 })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFilters(NO_FILTERS)}
                      className="text-action-primary hover:underline"
                    >
                      {t('clearFilters')}
                    </button>
                  </>
                ) : (
                  parentIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={rows.expandAll}
                        className="hover:text-ink-primary hover:underline"
                      >
                        {t('expandAll')}
                      </button>
                      <button
                        type="button"
                        onClick={() => rows.collapseAll(parentIds)}
                        className="hover:text-ink-primary hover:underline"
                      >
                        {t('collapseAll')}
                      </button>
                    </>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className={compact && scale && tasks && tasks.length > 0 ? 'relative mt-4' : undefined}>
        {compact && scale && tasks && tasks.length > 0 && (
          <>
            <TimelineGrid scale={scale} />
            <TimelineHeader scale={scale} />
          </>
        )}

        <Card className={compact && scale && tasks && tasks.length > 0 ? undefined : 'mt-4'}>
          {canEdit && !isLoading && (
            <QuickAddTask
              ref={quickAdd}
              orgSlug={orgSlug}
              projectKey={projectKey}
              placeholder={t('quickAdd')}
              className="relative border-b border-line px-2 py-1"
            />
          )}
          {isLoading ? null : tasks && tasks.length > 0 ? (
            filtered.tasks.length > 0 ? (
              group === 'STATUS' ? (
                groups.map((g) => (
                  <section key={g.status} aria-label={tStatus(g.status)}>
                    <h3 className="border-b border-line bg-surface-subtle px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                      {tStatus(g.status)}{' '}
                      <span className="font-normal text-ink-muted">· {g.tasks.length}</span>
                    </h3>
                    <TaskTree
                      tasks={g.tasks}
                      orgSlug={orgSlug}
                      projectKey={projectKey}
                      forceExpanded
                      collapsed={rows.collapsed}
                      onToggle={rows.toggle}
                      compact={compact}
                      members={members}
                      scale={scale}
                      canEdit={canEdit}
                    />
                  </section>
                ))
              ) : (
                <TaskTree
                  tasks={visible}
                  orgSlug={orgSlug}
                  projectKey={projectKey}
                  forceExpanded={filtering}
                  collapsed={rows.collapsed}
                  onToggle={rows.toggle}
                  compact={compact}
                  members={members}
                  scale={scale}
                  canEdit={canEdit}
                  // Ordering only makes sense on the full tree in its own order.
                  reorderAmong={
                    canEdit && !filtering && sort === 'DEFAULT' ? (tasks ?? []) : undefined
                  }
                />
              )
            ) : (
              <div className="p-6 text-center text-sm text-ink-secondary">
                <p>{t('noResults')}</p>
                <button
                  type="button"
                  onClick={() => setFilters(NO_FILTERS)}
                  className="mt-2 text-action-primary hover:underline"
                >
                  {t('clearFilters')}
                </button>
              </div>
            )
          ) : (
            <p className="p-6 text-sm text-ink-secondary">
              {canEdit ? t('emptyCanAdd') : t('empty')}
            </p>
          )}
        </Card>
      </div>

      <ImportTasksModal
        orgSlug={orgSlug}
        projectKey={projectKey}
        open={importOpen}
        onClose={() => setImportOpen(false)}
      />

      <NlTaskModal
        orgSlug={orgSlug}
        projectKey={projectKey}
        open={nlCreateOpen}
        onClose={() => setNlCreateOpen(false)}
        onSuggestions={setNlSuggestions}
      />

      {nlSuggestions && (
        <SuggestionsModal
          orgSlug={orgSlug}
          projectKey={projectKey}
          title={tAi('suggestionsTitle')}
          suggestions={nlSuggestions}
          open={nlSuggestions !== null}
          onClose={() => setNlSuggestions(null)}
        />
      )}
    </div>
  );
}

/** An on/off UI preference kept in this browser (off until the person turns it on). */
function useRememberedToggle(storageKey: string): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    try {
      setOn(localStorage.getItem(storageKey) === '1');
    } catch {
      // Blocked storage — stay off.
    }
  }, [storageKey]);
  const toggle = () =>
    setOn((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(storageKey, next ? '1' : '0');
      } catch {
        // Not remembered this time.
      }
      return next;
    });
  return [on, toggle];
}
