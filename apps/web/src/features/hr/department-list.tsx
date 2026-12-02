'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { DepartmentDto } from '@pmtool/shared-types';
import { ApiError, useDeleteDepartment } from '@pmtool/api-client';
import {
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  useToast,
} from '@pmtool/ui';
import { DepartmentFormModal } from './department-form-modal';
import { departmentOptions } from './org-chart';
import { PersonChip } from './person-chip';
import { useHr } from './use-hr';

export function DepartmentList({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('hr.departments');
  const toast = useToast();
  const { departments, employees, departmentById, employeeById, isLoading, canManageHr } =
    useHr(orgSlug);
  const remove = useDeleteDepartment(orgSlug);
  const [editing, setEditing] = useState<DepartmentDto | undefined>();
  const [formOpen, setFormOpen] = useState(false);

  const rows = useMemo(() => departmentOptions(departments), [departments]);
  const peopleIn = useMemo(() => {
    // Someone holding a secondary position here counts here too (once per department).
    const counts = new Map<string, number>();
    for (const e of employees) {
      if (e.status === 'TERMINATED') continue;
      const ids = new Set([e.departmentId, ...e.positions.map((p) => p.departmentId)]);
      for (const id of ids) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }, [employees]);

  function openForm(d?: DepartmentDto) {
    setEditing(d);
    setFormOpen(true);
  }

  function onDelete(d: DepartmentDto) {
    if (!window.confirm(t('deleteConfirm', { name: d.name }))) return;
    remove.mutate(d.id, {
      onSuccess: () => toast.success(t('deleted')),
      onError: (err) => toast.error(err instanceof ApiError ? err.message : String(err)),
    });
  }

  if (isLoading) return null;

  return (
    <div>
      {canManageHr && (
        <div className="mb-4 flex justify-end">
          <Button onClick={() => openForm()}>{t('add')}</Button>
        </div>
      )}
      <Card>
        {rows.length === 0 ? (
          <p className="p-6 text-sm text-ink-secondary">{t('empty')}</p>
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>{t('col.name')}</TableHeaderCell>
                <TableHeaderCell>{t('col.code')}</TableHeaderCell>
                <TableHeaderCell>{t('col.head')}</TableHeaderCell>
                <TableHeaderCell className="text-right">{t('col.people')}</TableHeaderCell>
                {canManageHr && <TableHeaderCell />}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => {
                const d = departmentById.get(row.id)!;
                const head = d.headId ? employeeById.get(d.headId) : undefined;
                return (
                  <TableRow key={d.id}>
                    <TableCell>
                      <span
                        style={{ paddingLeft: `${row.depth * 1.25}rem` }}
                        className="font-medium text-ink-primary"
                      >
                        {row.depth > 0 && <span className="mr-1 text-ink-muted">└</span>}
                        {d.name}
                      </span>
                      {d.description && (
                        <p
                          style={{ paddingLeft: `${row.depth * 1.25}rem` }}
                          className="truncate text-xs text-ink-muted"
                        >
                          {d.description}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{d.code ?? ''}</TableCell>
                    <TableCell>
                      {head ? <PersonChip orgSlug={orgSlug} employee={head} /> : ''}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {peopleIn.get(d.id) ?? 0}
                    </TableCell>
                    {canManageHr && (
                      <TableCell className="text-right">
                        <div className="row-actions inline-flex gap-1">
                          <Button variant="ghost" size="sm" onClick={() => openForm(d)}>
                            {t('edit')}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onDelete(d)}
                            disabled={remove.isPending}
                          >
                            {t('delete')}
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      <DepartmentFormModal
        orgSlug={orgSlug}
        open={formOpen}
        onClose={() => setFormOpen(false)}
        department={editing}
      />
    </div>
  );
}
