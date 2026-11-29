'use client';

import { useTranslations } from 'next-intl';
import type { EmployeeDto } from '@pmtool/shared-types';
import { Badge } from '@pmtool/ui';
import { Link } from '../../i18n/navigation';
import { UserAvatar } from '../people/user-avatar';
import { STATUS_BADGE } from './use-hr';

/** One person, linking to their record: avatar, name, job title, and their status when not simply active. */
export function PersonChip({
  orgSlug,
  employee,
  subtitle,
  size = 'sm',
}: {
  orgSlug: string;
  employee: EmployeeDto;
  subtitle?: string | null;
  size?: 'sm' | 'md';
}) {
  const tStatus = useTranslations('hr.status');
  const line = subtitle !== undefined ? subtitle : employee.jobTitle;
  return (
    <Link
      href={`/${orgSlug}/people/employees/${employee.id}`}
      className="flex min-w-0 items-center gap-2 rounded-md p-1 text-left hover:bg-surface-subtle"
    >
      <UserAvatar userId={employee.userId} name={employee.fullName} size={size} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-ink-primary">
          {employee.fullName}
        </span>
        {line && <span className="block truncate text-xs text-ink-secondary">{line}</span>}
      </span>
      {employee.status !== 'ACTIVE' && (
        <Badge variant={STATUS_BADGE[employee.status]} className="ml-auto shrink-0">
          {tStatus(employee.status)}
        </Badge>
      )}
    </Link>
  );
}
