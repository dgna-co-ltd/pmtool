'use client';

import { useParams } from 'next/navigation';
import { DepartmentList } from '../../../../../features/hr/department-list';

export default function DepartmentsPage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  return <DepartmentList orgSlug={orgSlug} />;
}
