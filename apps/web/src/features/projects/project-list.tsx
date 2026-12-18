'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { usePrograms, useProjects } from '@pmtool/api-client';
import type { ProjectDto } from '@pmtool/shared-types';
import { Badge, Button, Card, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { TaskPriorityBadge } from '../tasks/task-badges';
import { CreateProjectModal } from './create-project-modal';

const STATUS_VARIANT = {
  PLANNING: 'neutral',
  ACTIVE: 'success',
  ON_HOLD: 'warning',
  COMPLETED: 'info',
  ARCHIVED: 'neutral',
} as const;

export function ProjectList({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('projects.list');
  const tStatus = useTranslations('projects.status');
  const tPrivate = useTranslations('projects.private');
  const tProgram = useTranslations('programs.project');
  const tPriority = useTranslations('programs.priority');
  const { data: projects, isLoading } = useProjects(orgSlug);
  const { data: programs } = usePrograms(orgSlug);
  const [createOpen, setCreateOpen] = useState(false);

  // With programs, the projects are listed under their program; the rest come last.
  const groups: { id: string; title?: React.ReactNode; projects: ProjectDto[] }[] = [];
  if (projects) {
    const used = (programs ?? []).filter((pg) => projects.some((p) => p.programId === pg.id));
    for (const pg of used) {
      groups.push({
        id: pg.id,
        title: (
          <Link href={`/${orgSlug}/programs/${pg.key}`} className="hover:underline">
            <span className="font-mono text-xs text-ink-muted">{pg.key}</span> {pg.name}
          </Link>
        ),
        projects: projects.filter((p) => p.programId === pg.id),
      });
    }
    const inGroup = new Set(used.map((pg) => pg.id));
    const rest = projects.filter((p) => !p.programId || !inGroup.has(p.programId));
    if (rest.length > 0) {
      groups.push({ id: 'none', title: used.length > 0 ? tProgram('ungrouped') : undefined, projects: rest });
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-ink-primary">{t('title')}</h1>
          <p className="text-sm text-ink-secondary">{t('subtitle')}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>{t('create')}</Button>
      </div>

      <Card className="mt-6">
        {isLoading ? null : projects && projects.length > 0 ? (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Mã</TableHeaderCell>
                <TableHeaderCell>Tên dự án</TableHeaderCell>
                <TableHeaderCell>Trạng thái</TableHeaderCell>
                <TableHeaderCell>{tPriority('label')}</TableHeaderCell>
              </TableRow>
            </TableHead>
            {groups.map((group) => (
              <TableBody key={group.id}>
                {group.title && (
                  <TableRow>
                    <TableCell colSpan={4} className="bg-surface-subtle text-sm font-semibold text-ink-primary">
                      {group.title}
                    </TableCell>
                  </TableRow>
                )}
                {group.projects.map((project) => (
                  <TableRow key={project.id}>
                    <TableCell>
                      <Link
                        href={`/${orgSlug}/projects/${project.key}/tasks`}
                        className="font-mono text-xs font-semibold text-ink-primary hover:underline"
                      >
                        {project.key}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Link href={`/${orgSlug}/projects/${project.key}/tasks`} className="hover:underline">
                        {project.name}
                      </Link>
                      {project.isPrivate && (
                        <Badge variant="neutral" className="ml-2">
                          {tPrivate('badge')}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_VARIANT[project.status]}>{tStatus(project.status)}</Badge>
                    </TableCell>
                    <TableCell>
                      <TaskPriorityBadge priority={project.priority} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            ))}
          </Table>
        ) : (
          <p className="p-6 text-sm text-ink-secondary">{t('empty')}</p>
        )}
      </Card>

      <CreateProjectModal orgSlug={orgSlug} open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
