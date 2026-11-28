'use client';

import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { spawnProjectFromProductSchema, SpawnProjectFromProductInput } from '@pmtool/shared-types';
import { useSpawnProjectFromProduct, ApiError } from '@pmtool/api-client';
import { Button, FormField, Input, Modal } from '@pmtool/ui';
import { useRouter } from '../../i18n/navigation';

function slugifyKey(value: string): string {
  return value
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
}

export function SpawnProjectModal({
  orgSlug,
  productKey,
  open,
  onClose,
}: {
  orgSlug: string;
  productKey: string;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('products.projects.modal');
  const router = useRouter();
  const spawnProject = useSpawnProjectFromProduct(orgSlug, productKey);
  const [keyTouched, setKeyTouched] = useState(false);
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm<SpawnProjectFromProductInput>({ resolver: zodResolver(spawnProjectFromProductSchema) });

  const onSubmit = handleSubmit((data) => {
    spawnProject.mutate(data, {
      onSuccess: (project) => {
        reset();
        setKeyTouched(false);
        onClose();
        router.push(`/${orgSlug}/projects/${project.key}/tasks`);
      },
    });
  });

  return (
    <Modal open={open} onClose={onClose} title={t('title')}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormField label={t('name')} htmlFor="spawn-project-name" error={errors.name?.message}>
          <Input
            id="spawn-project-name"
            invalid={!!errors.name}
            {...register('name', {
              onChange: (e) => {
                if (!keyTouched) setValue('key', slugifyKey(e.target.value));
              },
            })}
          />
        </FormField>

        <FormField label={t('key')} htmlFor="spawn-project-key" hint={t('keyHint')} error={errors.key?.message}>
          <Input
            id="spawn-project-key"
            invalid={!!errors.key}
            {...register('key', { onChange: () => setKeyTouched(true) })}
          />
        </FormField>

        <FormField label={t('description')} htmlFor="spawn-project-description" error={errors.description?.message}>
          <textarea
            id="spawn-project-description"
            rows={3}
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus"
            {...register('description')}
          />
        </FormField>

        {spawnProject.isError && (
          <p role="alert" className="text-sm text-danger">
            {spawnProject.error instanceof ApiError ? spawnProject.error.message : 'Có lỗi xảy ra'}
          </p>
        )}

        <div className="mt-2 flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" disabled={spawnProject.isPending}>
            {t('submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
