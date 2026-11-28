'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useProductProjects, useProductResearch } from '@pmtool/api-client';
import { Badge, Button, Card, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { usePermissions } from '../projects/use-permissions';
import { SpawnProjectModal } from './spawn-project-modal';

const STATUS_VARIANT = {
  PLANNING: 'neutral',
  ACTIVE: 'success',
  ON_HOLD: 'warning',
  COMPLETED: 'info',
  ARCHIVED: 'neutral',
} as const;

export function ProductProjectsView({ orgSlug, productKey }: { orgSlug: string; productKey: string }) {
  const t = useTranslations('products.projects');
  const tStatus = useTranslations('projects.status');
  const { data: projects, isLoading } = useProductProjects(orgSlug, productKey);
  const { data: research } = useProductResearch(orgSlug, productKey);
  const { canManage } = usePermissions(orgSlug);
  const [spawnOpen, setSpawnOpen] = useState(false);
  const canSpawn = research?.status === 'APPROVED';

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-ink-primary">{t('title')}</h1>
          <p className="text-sm text-ink-secondary">{t('subtitle')}</p>
        </div>
        {canManage && (
          <div className="text-right">
            <Button onClick={() => setSpawnOpen(true)} disabled={!canSpawn}>
              {t('create')}
            </Button>
            {!canSpawn && <p className="mt-1 max-w-xs text-xs text-ink-muted">{t('blockedHint')}</p>}
          </div>
        )}
      </div>

      <Card className="mt-6">
        {isLoading ? null : projects && projects.length > 0 ? (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Mã</TableHeaderCell>
                <TableHeaderCell>Tên dự án</TableHeaderCell>
                <TableHeaderCell>Trạng thái</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {projects.map((project) => (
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
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[project.status]}>{tStatus(project.status)}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="p-6 text-sm text-ink-secondary">{t('empty')}</p>
        )}
      </Card>

      <SpawnProjectModal orgSlug={orgSlug} productKey={productKey} open={spawnOpen} onClose={() => setSpawnOpen(false)} />
    </div>
  );
}
