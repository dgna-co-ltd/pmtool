'use client';

import { useTranslations } from 'next-intl';
import { TASK_PRIORITIES, type TaskPriority } from '@pmtool/shared-types';
import { FormField, Select } from '@pmtool/ui';

/** Priority of a project or program: lists put the most urgent first. */
export function PrioritySelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: TaskPriority;
  onChange: (priority: TaskPriority) => void;
}) {
  const t = useTranslations('programs.priority');
  const tLevel = useTranslations('tasks.priority');
  return (
    <FormField label={t('label')} htmlFor={id} hint={t('hint')}>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value as TaskPriority)}>
        {[...TASK_PRIORITIES].reverse().map((p) => (
          <option key={p} value={p}>
            {tLevel(p)}
          </option>
        ))}
      </Select>
    </FormField>
  );
}
