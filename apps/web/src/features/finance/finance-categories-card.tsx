'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError, useManageFinanceCategories } from '@pmtool/api-client';
import { MAX_FINANCE_CATEGORIES, type FinanceCategoryDto } from '@pmtool/shared-types';
import { Badge, Button, Card, Input, useToast } from '@pmtool/ui';
import { useCanManageFinanceCategories, useCategories } from './finance-utils';

/** Organization settings: Owners and Admins add, rename, reorder, hide and delete expense categories. */
export function FinanceCategoriesCard({ orgSlug }: { orgSlug: string }) {
  const canManage = useCanManageFinanceCategories(orgSlug);
  if (!canManage) return null;
  return <FinanceCategoriesEditor orgSlug={orgSlug} />;
}

function FinanceCategoriesEditor({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('finance.categories');
  const toast = useToast();
  const { categories } = useCategories(orgSlug);
  const { create, update, remove, reorder } = useManageFinanceCategories(orgSlug);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const busy = create.isPending || update.isPending || remove.isPending || reorder.isPending;
  const fail = (err: Error) => toast.error(err instanceof ApiError ? err.message : t('error'));

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    create.mutate(name.trim(), { onSuccess: () => setName(''), onError: fail });
  };
  const saveName = () => {
    if (!renaming) return;
    const current = categories.find((c) => c.id === renaming.id)?.name;
    if (!renaming.name.trim() || renaming.name.trim() === current) return setRenaming(null);
    update.mutate(
      { id: renaming.id, name: renaming.name.trim() },
      { onSuccess: () => setRenaming(null), onError: fail },
    );
  };
  const move = (index: number, by: -1 | 1) => {
    const ids = categories.map((c) => c.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + by, 0, moved!);
    reorder.mutate(ids, { onError: fail });
  };
  const usage = (c: FinanceCategoryDto) => (c.usageCount ? t('usage', { count: c.usageCount }) : t('unused'));

  return (
    <Card id="finance-categories" className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="text-sm font-semibold text-ink-primary">{t('title')}</h2>
        <p className="mt-1 text-xs text-ink-secondary">{t('subtitle')}</p>
      </div>

      <ul className="divide-y divide-line rounded-md border border-line">
        {categories.map((c, i) => (
          <li key={c.id} aria-label={c.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
            {renaming?.id === c.id ? (
              <form
                className="flex min-w-0 flex-1 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveName();
                }}
              >
                <Input
                  autoFocus
                  aria-label={t('newName')}
                  maxLength={60}
                  value={renaming.name}
                  onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                  onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                  className="h-8"
                />
                <Button type="submit" size="sm" disabled={busy}>
                  {t('save')}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setRenaming(null)}>
                  {t('cancel')}
                </Button>
              </form>
            ) : (
              <div className="min-w-0 flex-1">
                <span className={c.archived ? 'text-ink-muted line-through' : 'font-medium text-ink-primary'}>
                  {c.name}
                </span>
                {c.archived && (
                  <Badge variant="neutral" className="ml-2">
                    {t('archived')}
                  </Badge>
                )}
                <span className="ml-2 text-xs text-ink-muted">{usage(c)}</span>
              </div>
            )}
            {renaming?.id !== c.id && (
              <div className="flex gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || i === 0}
                  aria-label={`${t('moveUp')}: ${c.name}`}
                  title={t('moveUp')}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || i === categories.length - 1}
                  aria-label={`${t('moveDown')}: ${c.name}`}
                  title={t('moveDown')}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`${t('rename')}: ${c.name}`}
                  onClick={() => setRenaming({ id: c.id, name: c.name })}
                >
                  {t('rename')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`${c.archived ? t('unarchive') : t('archive')}: ${c.name}`}
                  title={c.archived ? undefined : t('archiveHint')}
                  onClick={() => update.mutate({ id: c.id, archived: !c.archived }, { onError: fail })}
                >
                  {c.archived ? t('unarchive') : t('archive')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || c.usageCount > 0}
                  aria-label={`${t('delete')}: ${c.name}`}
                  title={c.usageCount > 0 ? t('deleteUsedHint') : undefined}
                  onClick={() => {
                    if (!window.confirm(t('deleteConfirm', { name: c.name }))) return;
                    remove.mutate(c.id, { onError: fail });
                  }}
                >
                  {t('delete')}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {categories.length < MAX_FINANCE_CATEGORIES && (
        <form onSubmit={add} className="flex gap-2">
          <Input
            aria-label={t('newName')}
            placeholder={t('newPlaceholder')}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="max-w-xs"
          />
          <Button type="submit" disabled={busy || !name.trim()}>
            {t('add')}
          </Button>
        </form>
      )}
    </Card>
  );
}
