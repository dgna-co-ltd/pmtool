'use client';

import { useMemo } from 'react';
import { useFinanceCategories, useMe, useOrganizationMembers } from '@pmtool/api-client';
import { hasFinanceAccess, type ExpenseDto, type FinanceCategoryDto } from '@pmtool/shared-types';

/** Whether the signed-in person may see finances here; undefined while still loading. Mirrors FinanceAccessGuard. */
export function useFinanceAccess(orgSlug: string | undefined): boolean | undefined {
  const { data: me } = useMe();
  const { data: members } = useOrganizationMembers(orgSlug);
  if (!me || !members) return undefined;
  const mine = members.find((m) => m.userId === me.id);
  return hasFinanceAccess(mine?.role, mine?.financeAccess);
}

/** Owners and Admins manage the category list; undefined while still loading. */
export function useCanManageFinanceCategories(orgSlug: string | undefined): boolean | undefined {
  const { data: me } = useMe();
  const { data: members } = useOrganizationMembers(orgSlug);
  if (!me || !members) return undefined;
  const role = members.find((m) => m.userId === me.id)?.role;
  return role === 'OWNER' || role === 'ADMIN';
}

/** The organization's categories in order, plus a name lookup that also covers archived ones. */
export function useCategories(orgSlug: string | undefined): {
  categories: FinanceCategoryDto[];
  nameOf: (id: string) => string;
} {
  const { data } = useFinanceCategories(orgSlug);
  return useMemo(() => {
    const categories = data ?? [];
    const names = new Map(categories.map((c) => [c.id, c.name]));
    return { categories, nameOf: (id: string) => names.get(id) ?? '—' };
  }, [data]);
}

const vnd = new Intl.NumberFormat('vi-VN');

/** 3500000 → "3.500.000 ₫" */
export function formatVnd(amount: number): string {
  return `${vnd.format(amount)} ₫`;
}

/** Compact form for tight spots: 3500000000 → "3,5 tỷ", 12500000 → "12,5 tr". */
export function formatVndShort(amount: number, locale: string): string {
  const en = locale !== 'vi';
  const fmt = (n: number) => n.toLocaleString(en ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 });
  if (amount >= 1e9) return `${fmt(amount / 1e9)} ${en ? 'B' : 'tỷ'}`;
  if (amount >= 1e6) return `${fmt(amount / 1e6)} ${en ? 'M' : 'tr'}`;
  if (amount >= 1e3) return `${fmt(amount / 1e3)} ${en ? 'K' : 'k'}`;
  return fmt(amount);
}

/** Digits only, so "3.500.000", "3,500,000" and "3500000 đ" all read as 3500000. Empty → undefined. */
export function parseVnd(text: string): number | undefined {
  const digits = text.replace(/\D/g, '');
  return digits ? Number(digits) : undefined;
}

/** "2026-12-05" → "05/12/2026" */
export function formatDay(key: string): string {
  const [y, m, d] = key.split('-');
  return `${d}/${m}/${y}`;
}

const cell = (v: string | number | null) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** A spreadsheet-ready CSV (BOM so Excel reads the Vietnamese correctly). */
export function expensesCsv(
  rows: ExpenseDto[],
  headers: string[],
  categoryLabel: (categoryId: string) => string,
  paymentLabel: (e: ExpenseDto) => [string, string],
): string {
  const lines = rows.map((e) =>
    [e.spentOn, categoryLabel(e.categoryId), e.description, e.amount, ...paymentLabel(e), e.vendor, e.reference, e.note]
      .map(cell)
      .join(','),
  );
  return `﻿${[headers.map(cell).join(','), ...lines].join('\n')}\n`;
}
