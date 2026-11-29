'use client';

import { useParams } from 'next/navigation';
import { EmployeeList } from '../../../../../features/hr/employee-list';

export default function EmployeesPage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  return <EmployeeList orgSlug={orgSlug} />;
}
