'use client';

import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { createProductSchema, CreateProductInput } from '@pmtool/shared-types';
import { useCreateProduct, ApiError } from '@pmtool/api-client';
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

export function CreateProductModal({
  orgSlug,
  open,
  onClose,
}: {
  orgSlug: string;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('products.create');
  const router = useRouter();
  const createProduct = useCreateProduct(orgSlug);
  const [keyTouched, setKeyTouched] = useState(false);
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CreateProductInput>({ resolver: zodResolver(createProductSchema) });

  const onSubmit = handleSubmit((data) => {
    createProduct.mutate(data, {
      onSuccess: (product) => {
        reset();
        setKeyTouched(false);
        onClose();
        router.push(`/${orgSlug}/products/${product.key}`);
      },
    });
  });

  return (
    <Modal open={open} onClose={onClose} title={t('title')}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormField label={t('name')} htmlFor="product-name" error={errors.name?.message}>
          <Input
            id="product-name"
            invalid={!!errors.name}
            {...register('name', {
              onChange: (e) => {
                if (!keyTouched) setValue('key', slugifyKey(e.target.value));
              },
            })}
          />
        </FormField>

        <FormField label={t('key')} htmlFor="product-key" hint={t('keyHint')} error={errors.key?.message}>
          <Input
            id="product-key"
            invalid={!!errors.key}
            {...register('key', { onChange: () => setKeyTouched(true) })}
          />
        </FormField>

        <FormField label={t('description')} htmlFor="product-description" error={errors.description?.message}>
          <textarea
            id="product-description"
            rows={3}
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus"
            {...register('description')}
          />
        </FormField>

        {createProduct.isError && (
          <p role="alert" className="text-sm text-danger">
            {createProduct.error instanceof ApiError ? createProduct.error.message : 'Có lỗi xảy ra'}
          </p>
        )}

        <div className="mt-2 flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" disabled={createProduct.isPending}>
            {t('submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
