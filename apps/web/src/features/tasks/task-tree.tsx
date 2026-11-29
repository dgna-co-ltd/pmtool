'use client';

import { flattenVisible, groupByParent } from './tree-rows';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { subtreeIds, useDeleteTask, useMoveTask, useTasks } from '@pmtool/api-client';
import type { TaskDto } from '@pmtool/shared-types';
import { Badge, Button, Modal, useToast } from '@pmtool/ui';
import { UserAvatar } from '../people/user-avatar';
import { Link } from '../../i18n/navigation';
import { formatDate } from '../../lib/date-input';
import { TaskPriorityBadge } from './task-badges';
import { QuickAddTask } from './quick-add-task';
import { MoreIcon, PencilIcon, TrashIcon } from './task-list-icons';
import { dueState, type DueState } from './task-filters';
import {
  DescriptionToggle,
  DoneToggle,
  InlineAssignee,
  InlineDates,
  InlineDescription,
  InlineDue,
  InlinePercent,
  InlineStatus,
  InlineTitleEditor,
} from './task-row-quick-edit';
import { InlineGanttBar } from './inline-gantt-bar';
import type { TimelineScale } from './timeline-scale';
import { neighbourSiblings, planMove, type DropZone } from '../wbs/wbs-move';

type Member = { userId: string; user?: { fullName: string; avatarUrl: string | null } | null };

interface Reorder {
  dragId: string | null;
  over: { id: string; zone: DropZone } | null;
  setDragId: (id: string | null) => void;
  setOver: (over: { id: string; zone: DropZone } | null) => void;
  allTasks: TaskDto[];
  moveTo: (taskId: string, targetId: string, zone: DropZone) => void;
}
/** Present only while drag-and-drop ordering makes sense (unfiltered, default order). */
const ReorderCtx = createContext<Reorder | null>(null);

/** Present only for people who may change tasks; without it rows are read-only. */
const EditCtx = createContext<{ requestDelete: (task: TaskDto) => void } | null>(null);

const DUE_VARIANT: Record<DueState, 'danger' | 'warning' | 'neutral'> = {
  overdue: 'danger',
  today: 'warning',
  soon: 'warning',
  normal: 'neutral',
  done: 'neutral',
};

function AssigneeStack({ task }: { task: TaskDto }) {
  const tRoles = useTranslations('tasks.roles');
  const primary = task.assignees.find((a) => a.role === 'PRIMARY');
  const supporters = task.assignees.filter((a) => a.role === 'SUPPORT');
  if (!primary && supporters.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center gap-1">
      {primary && (
        <span title={`${primary.fullName} — ${tRoles('assignee')}`}>
          <UserAvatar
            userId={primary.id}
            name={primary.fullName}
            character={primary.mascotCharacter}
          />
        </span>
      )}
      {supporters.length > 0 && (
        <span
          title={supporters.map((s) => `${s.fullName} — ${tRoles('supporter')}`).join('\n')}
          className="rounded-full bg-surface-subtle px-1.5 py-0.5 text-xs text-ink-secondary"
        >
          +{supporters.length}
        </span>
      )}
    </span>
  );
}

function TaskRow({
  task,
  depth,
  grouped,
  orgSlug,
  projectKey,
  collapsed,
  toggle,
  forceExpanded,
  flat = false,
  compact = false,
  members,
  scale,
}: {
  task: TaskDto;
  depth: number;
  grouped: Map<string | null, TaskDto[]>;
  orgSlug: string;
  projectKey: string;
  collapsed: Set<string>;
  toggle: (id: string) => void;
  forceExpanded: boolean;
  /** Render just this row; the caller lists descendants itself (used for windowed rendering). */
  flat?: boolean;
  /** Focus view: assignee/dates/%complete/description become directly editable in the row instead of read-only. */
  compact?: boolean;
  members?: Member[];
  /** The whole list's shared timeline scale (timeline-scale.ts), so this row's Gantt bar lines up with every other row's. */
  scale?: TimelineScale;
}) {
  const t = useTranslations('tasks.list');
  const reorder = useContext(ReorderCtx);
  const edit = useContext(EditCtx);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [descOpen, setDescOpen] = useState(false);
  const children = grouped.get(task.id) ?? [];
  const expanded = forceExpanded || !collapsed.has(task.id);
  const href = `/${orgSlug}/projects/${projectKey}/tasks/${task.id}`;
  const due = dueState(task.dueDate, task.status);
  const doneChildren = children.filter((c) => c.status === 'DONE').length;
  const indent = 8 + depth * 20;
  const indentPhone = 4 + depth * 12;

  return (
    <>
      <div
        data-testid={`task-row-${task.humanKey}`}
        draggable={Boolean(reorder) && !renaming}
        onDragStart={(e) => {
          if (!reorder || renaming) return;
          reorder.setDragId(task.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', task.id);
        }}
        onDragEnd={() => {
          reorder?.setDragId(null);
          reorder?.setOver(null);
        }}
        onDragOver={(e) => {
          if (!reorder?.dragId) return;
          const box = e.currentTarget.getBoundingClientRect();
          const y = (e.clientY - box.top) / box.height;
          const zone: DropZone = y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside';
          if (!planMove(reorder.allTasks, reorder.dragId, task.id, zone)) {
            reorder.setOver(null);
            return;
          }
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (reorder.over?.id !== task.id || reorder.over.zone !== zone)
            reorder.setOver({ id: task.id, zone });
        }}
        onDrop={(e) => {
          if (!reorder) return;
          e.preventDefault();
          if (reorder.dragId && reorder.over)
            reorder.moveTo(reorder.dragId, reorder.over.id, reorder.over.zone);
          reorder.setDragId(null);
          reorder.setOver(null);
        }}
        className={`group border-b border-line py-2 ${compact ? 'pr-2' : 'pl-[var(--indent-phone)] pr-2 sm:pl-[var(--indent)]'} hover:bg-surface-subtle ${
          reorder?.dragId === task.id ? 'opacity-40' : ''
        } ${reorder?.over?.id === task.id && reorder.over.zone === 'inside' ? 'ring-2 ring-inset ring-action-primary' : ''} ${
          reorder?.over?.id === task.id && reorder.over.zone === 'before'
            ? 'border-t-2 border-t-action-primary'
            : ''
        } ${reorder?.over?.id === task.id && reorder.over.zone === 'after' ? 'border-b-2 border-b-action-primary' : ''}`}
        style={
          compact
            ? undefined
            : ({
                '--indent': `${indent}px`,
                '--indent-phone': `${indentPhone}px`,
              } as React.CSSProperties)
        }
      >
        {(() => {
          // A Fragment, not a div: in the non-compact branch these items must be direct flex
          // children of the same row as the fields div (matching the original single-line layout
          // exactly); the compact branch wraps it in its own div to make it its own line.
          const titleItems = (
            <>
              {children.length > 0 ? (
                <button
                  type="button"
                  onClick={() => toggle(task.id)}
                  aria-label={expanded ? t('collapse') : t('expand')}
                  aria-expanded={expanded}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-surface-subtle"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className={expanded ? 'rotate-90 transition-transform' : 'transition-transform'}
                  >
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </button>
              ) : (
                <span className="w-6 shrink-0" />
              )}

              {reorder && (
                <span className="hidden shrink-0 opacity-0 focus-within:opacity-100 group-hover:opacity-100 sm:flex">
                  {(
                    [
                      ['up', '↑', t('moveUp')],
                      ['down', '↓', t('moveDown')],
                    ] as const
                  ).map(([action, glyph, label]) => (
                    <button
                      key={action}
                      type="button"
                      aria-label={`${label}: ${task.title}`}
                      title={label}
                      onClick={() => {
                        const { prev, next } = neighbourSiblings(reorder.allTasks, task.id);
                        if (action === 'up' && prev) reorder.moveTo(task.id, prev.id, 'before');
                        if (action === 'down' && next) reorder.moveTo(task.id, next.id, 'after');
                      }}
                      className="h-6 w-5 rounded text-xs text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
                    >
                      {glyph}
                    </button>
                  ))}
                </span>
              )}
              {edit && <DoneToggle task={task} orgSlug={orgSlug} projectKey={projectKey} />}
              <Link
                href={href}
                className={`shrink-0 font-mono text-xs text-ink-muted hover:underline ${
                  compact ? '' : 'hidden sm:inline'
                }`}
              >
                {task.isMilestone && (
                  <span
                    aria-label={t('milestone')}
                    title={t('milestone')}
                    className="mr-1 text-action-primary"
                  >
                    ◆
                  </span>
                )}
                {task.humanKey}
              </Link>
              {renaming ? (
                <InlineTitleEditor
                  task={task}
                  orgSlug={orgSlug}
                  projectKey={projectKey}
                  onDone={() => setRenaming(false)}
                />
              ) : (
                <Link
                  href={href}
                  title={task.title}
                  onDoubleClick={
                    edit
                      ? (e) => {
                          e.preventDefault();
                          setRenaming(true);
                        }
                      : undefined
                  }
                  className={`line-clamp-2 min-w-0 flex-1 break-words text-sm hover:underline sm:basis-[11rem] sm:truncate ${
                    task.status === 'DONE' ? 'text-ink-muted line-through' : 'text-ink-primary'
                  }`}
                >
                  {task.title}
                </Link>
              )}

              {!compact && children.length > 0 && (
                // On a phone the count rides on the title line so the field line keeps to one row.
                <span
                  aria-hidden="true"
                  className="shrink-0 text-xs tabular-nums text-ink-secondary sm:hidden"
                >
                  {doneChildren}/{children.length}
                </span>
              )}
              {edit && !renaming && (
                <RowMenu
                  label={`${t('moreActions')} — ${task.humanKey}`}
                  items={[
                    { label: t('rename'), onClick: () => setRenaming(true) },
                    ...(reorder
                      ? (['up', 'down'] as const).map((dir) => ({
                          label: dir === 'up' ? t('moveUp') : t('moveDown'),
                          onClick: () => {
                            const { prev, next } = neighbourSiblings(reorder.allTasks, task.id);
                            if (dir === 'up' && prev) reorder.moveTo(task.id, prev.id, 'before');
                            if (dir === 'down' && next) reorder.moveTo(task.id, next.id, 'after');
                          },
                        }))
                      : []),
                    {
                      label: t('addSubtask'),
                      onClick: () => {
                        if (!expanded) toggle(task.id);
                        setAddingSubtask(true);
                      },
                    },
                    { label: t('delete'), danger: true, onClick: () => edit.requestDelete(task) },
                  ]}
                />
              )}
              {edit && !renaming && (
                // A phone has no hover, so there these live in the ⋯ menu instead; on a mouse they show with the row.
                <span className="hidden shrink-0 items-center sm:order-last sm:flex sm:opacity-0 sm:focus-within:opacity-100 sm:group-hover:opacity-100">
                  {(
                    [
                      ['rename', <PencilIcon key="i" />, t('rename'), () => setRenaming(true)],
                      [
                        'subtask',
                        <span key="i" className="text-base leading-none">
                          +
                        </span>,
                        t('addSubtask'),
                        () => {
                          if (!expanded) toggle(task.id);
                          setAddingSubtask(true);
                        },
                      ],
                      [
                        'delete',
                        <TrashIcon key="i" />,
                        t('delete'),
                        () => edit.requestDelete(task),
                      ],
                    ] as const
                  ).map(([id, icon, label, onClick]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={onClick}
                      aria-label={`${label} — ${task.humanKey}`}
                      title={label}
                      className={`flex h-7 w-7 items-center justify-center rounded text-ink-muted hover:bg-surface-subtle ${
                        id === 'delete' ? 'hover:text-danger' : 'hover:text-ink-primary'
                      }`}
                    >
                      {icon}
                    </button>
                  ))}
                </span>
              )}
              {compact && (
                <DescriptionToggle
                  taskHumanKey={task.humanKey}
                  hasDescription={Boolean(task.description)}
                  open={descOpen}
                  onToggle={() => setDescOpen((o) => !o)}
                />
              )}
            </>
          );

          if (!compact) {
            return (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <div className="flex w-full min-w-0 items-center gap-x-2 sm:contents">
                  {titleItems}
                </div>
                <div className="flex flex-wrap items-center gap-1 pl-1 sm:flex-nowrap sm:gap-2 sm:pl-0">
                  {children.length > 0 && (
                    <span
                      title={t('subtasksDone', { done: doneChildren, total: children.length })}
                      className="hidden shrink-0 text-xs tabular-nums text-ink-secondary sm:inline"
                    >
                      {doneChildren}/{children.length}
                    </span>
                  )}
                  {edit ? (
                    <>
                      <span className="flex shrink-0 justify-start sm:w-14">
                        <InlineAssignee
                          task={task}
                          orgSlug={orgSlug}
                          projectKey={projectKey}
                          members={members ?? []}
                        />
                      </span>
                      <InlineDue task={task} orgSlug={orgSlug} projectKey={projectKey} />
                      <InlinePercent task={task} orgSlug={orgSlug} projectKey={projectKey} />
                    </>
                  ) : (
                    <>
                      <AssigneeStack task={task} />
                      {task.dueDate && due && (
                        <Badge
                          variant={DUE_VARIANT[due]}
                          title={`${t('due')}: ${formatDate(task.dueDate)}`}
                          className={due === 'done' ? 'opacity-60' : undefined}
                        >
                          {due === 'overdue' ? `${t('overdue')} · ` : ''}
                          {new Date(task.dueDate).toLocaleDateString('vi-VN', {
                            day: 'numeric',
                            month: 'numeric',
                            timeZone: 'UTC',
                          })}
                        </Badge>
                      )}
                      {task.percentComplete > 0 && (
                        <span
                          title={`${task.percentComplete}%`}
                          className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-ink-secondary"
                        >
                          <span className="h-1.5 w-10 overflow-hidden rounded-full bg-surface-subtle">
                            <span
                              className="block h-full rounded-full bg-action-primary"
                              style={{ width: `${task.percentComplete}%` }}
                            />
                          </span>
                          {task.percentComplete}%
                        </span>
                      )}
                    </>
                  )}
                  {edit && <InlineStatus task={task} orgSlug={orgSlug} projectKey={projectKey} />}
                </div>
              </div>
            );
          }

          // Compact (Focus view): a fixed-width task-info column on the left, the Gantt bar in the
          // remaining space on the right — a real two-column layout, not a bar stacked under the fields.
          return (
            <div className="flex items-stretch">
              {/* Column width mirrors TASK_INFO_COL_PX (timeline-scale.ts) — Tailwind arbitrary values can't take a JS variable, so kept in sync by hand. */}
              <div
                className="min-w-0 flex-1 sm:w-[480px] sm:flex-none"
                style={{ paddingLeft: indent }}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">{titleItems}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <InlineAssignee
                    task={task}
                    orgSlug={orgSlug}
                    projectKey={projectKey}
                    members={members ?? []}
                  />
                  <InlineDates task={task} orgSlug={orgSlug} projectKey={projectKey} />
                  <InlinePercent task={task} orgSlug={orgSlug} projectKey={projectKey} />
                  <TaskPriorityBadge priority={task.priority} />
                  <InlineStatus task={task} orgSlug={orgSlug} projectKey={projectKey} />
                </div>
              </div>
              {scale && (
                <div className="hidden flex-1 items-center border-l border-line sm:flex">
                  <InlineGanttBar task={task} scale={scale} />
                </div>
              )}
            </div>
          );
        })()}
        {compact && descOpen && (
          <InlineDescription
            task={task}
            orgSlug={orgSlug}
            projectKey={projectKey}
            indent={indent + 24}
          />
        )}
      </div>

      {addingSubtask && (
        <QuickAddTask
          orgSlug={orgSlug}
          projectKey={projectKey}
          parentTaskId={task.id}
          autoFocus
          placeholder={t('quickAddSubtask', { key: task.humanKey })}
          onDone={() => setAddingSubtask(false)}
          className={`border-b border-line bg-surface-subtle/50 py-1 pr-2 ${
            compact ? 'pl-[var(--indent)]' : 'pl-[var(--indent-phone)] sm:pl-[var(--indent)]'
          }`}
          style={
            {
              '--indent': `${indent + 20}px`,
              '--indent-phone': `${indentPhone + 12}px`,
            } as React.CSSProperties
          }
        />
      )}

      {!flat &&
        expanded &&
        children.map((child) => (
          <TaskRow
            key={child.id}
            task={child}
            depth={depth + 1}
            grouped={grouped}
            orgSlug={orgSlug}
            projectKey={projectKey}
            collapsed={collapsed}
            toggle={toggle}
            forceExpanded={forceExpanded}
            compact={compact}
            members={members}
            scale={scale}
          />
        ))}
    </>
  );
}

/** Rows drawn first, and per step while scrolling: a project of thousands of tasks must not build tens of thousands of DOM nodes up front. */
const FIRST_BATCH = 150;
const NEXT_BATCH = 200;

export function TaskTree({
  tasks,
  orgSlug,
  projectKey,
  forceExpanded = false,
  collapsed,
  onToggle,
  reorderAmong,
  compact = false,
  members,
  scale,
  canEdit = true,
}: {
  tasks: TaskDto[];
  orgSlug: string;
  projectKey: string;
  /** While filtering, every parent is shown open so matches are never hidden inside a collapsed row. */
  forceExpanded?: boolean;
  collapsed: Set<string>;
  onToggle: (id: string) => void;
  /** Every task of the project; when given, rows can be dragged to reorder or re-parent them. */
  reorderAmong?: TaskDto[];
  /** Focus view: assignee/dates/%complete/description become directly editable in each row. */
  compact?: boolean;
  members?: Member[];
  scale?: TimelineScale;
  /** False for read-only roles: no done toggle, rename, add or delete in the rows. */
  canEdit?: boolean;
}) {
  const t = useTranslations('tasks.list');
  const tDetail = useTranslations('tasks.detail');
  const toast = useToast();
  const deleteTask = useDeleteTask(orgSlug, projectKey);
  // The whole project's tasks (already cached by the page), so a filtered view still counts every subtask a delete takes.
  const { data: allTasks } = useTasks(orgSlug, projectKey);
  const [toDelete, setToDelete] = useState<TaskDto | null>(null);
  const editCtx = useMemo(() => (canEdit ? { requestDelete: setToDelete } : null), [canEdit]);
  const grouped = useMemo(() => groupByParent(tasks), [tasks]);
  const flat = useMemo(
    () => flattenVisible(grouped.get(null) ?? [], grouped, collapsed, forceExpanded),
    [grouped, collapsed, forceExpanded],
  );
  const [limit, setLimit] = useState(FIRST_BATCH);
  const sentinel = useRef<HTMLDivElement>(null);
  const shown = flat.slice(0, limit);
  const hasMore = flat.length > shown.length;
  useEffect(() => {
    if (!hasMore || !sentinel.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + NEXT_BATCH);
      },
      { rootMargin: '600px' },
    );
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [hasMore, shown.length]);
  const moveTask = useMoveTask(orgSlug, projectKey);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; zone: DropZone } | null>(null);
  const reorder: Reorder | null = reorderAmong
    ? {
        dragId,
        over,
        setDragId,
        setOver,
        allTasks: reorderAmong,
        moveTo: (taskId, targetId, zone) => {
          const plan = planMove(reorderAmong, taskId, targetId, zone);
          if (plan) moveTask.mutate({ taskId, input: plan });
        },
      }
    : null;

  const deleteCount = toDelete ? subtreeIds(allTasks ?? tasks, toDelete.id).size - 1 : 0;
  const confirmDelete = () => {
    if (!toDelete) return;
    const target = toDelete;
    setToDelete(null);
    deleteTask.mutate(target.id, {
      onSuccess: () => toast.success(t('deleted', { key: target.humanKey })),
      onError: () => toast.error(tDetail('deleteError')),
    });
  };

  return (
    <EditCtx.Provider value={editCtx}>
      <ReorderCtx.Provider value={reorder}>
        <div>
          {shown.map(({ task, depth }) => (
            <TaskRow
              key={task.id}
              task={task}
              depth={depth}
              grouped={grouped}
              orgSlug={orgSlug}
              projectKey={projectKey}
              collapsed={collapsed}
              toggle={onToggle}
              forceExpanded={forceExpanded}
              flat
              compact={compact}
              members={members}
              scale={scale}
            />
          ))}
          {hasMore && (
            <div
              ref={sentinel}
              className="px-4 py-3 text-center text-xs text-ink-muted"
              data-testid="tree-more"
            >
              {shown.length} / {flat.length}
            </div>
          )}
        </div>
      </ReorderCtx.Provider>
      <Modal
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title={tDetail('deleteConfirmTitle')}
        description={
          toDelete
            ? `${toDelete.humanKey} — ${toDelete.title}. ${
                deleteCount > 0
                  ? t('deleteWithSubtasks', { count: deleteCount })
                  : t('deleteNoUndo')
              }`
            : undefined
        }
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setToDelete(null)}>
              {t('cancel')}
            </Button>
            <Button type="button" variant="danger" autoFocus onClick={confirmDelete}>
              {tDetail('delete')}
            </Button>
          </>
        }
      />
    </EditCtx.Provider>
  );
}

/** Which parent rows are collapsed, remembered per project so a reload keeps the tree as you left it. */
export function useCollapsedRows(orgSlug: string, projectKey: string) {
  const storageKey = `pmtool:tasks-collapsed:${orgSlug}/${projectKey}`;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) setCollapsed(new Set(JSON.parse(raw) as string[]));
    } catch {
      // Private mode / blocked storage — start expanded.
    }
  }, [storageKey]);

  const save = (next: Set<string>) => {
    setCollapsed(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(Array.from(next)));
    } catch {
      // Not persisted this session.
    }
  };

  return {
    collapsed,
    toggle: (id: string) => {
      const next = new Set(collapsed);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      save(next);
    },
    expandAll: () => save(new Set()),
    collapseAll: (parentIds: string[]) => save(new Set(parentIds)),
  };
}

/**
 * The row's actions on a phone: one ⋯ button opening a short list, instead of three tiny icons that
 * would crowd the title (and that a mouse user only sees on hover anyway). Hidden from sm up.
 */
function RowMenu({
  label,
  items,
}: {
  label: string;
  items: { label: string; onClick: () => void; danger?: boolean }[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative shrink-0 sm:hidden">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 w-8 items-center justify-center rounded text-ink-muted active:bg-surface-subtle"
      >
        <MoreIcon />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            role="menu"
            aria-label={label}
            className="absolute right-0 top-full z-50 flex w-48 flex-col glass-strong rounded-md py-1"
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
                className={`px-4 py-2.5 text-left text-sm active:bg-surface-subtle ${
                  item.danger ? 'text-danger' : 'text-ink-primary'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </span>
  );
}
