'use client';

import { useParams } from 'next/navigation';
import { EmployeeDetail } from '../../../../../../features/hr/employee-detail';

export default function EmployeePage() {
  const { orgSlug, employeeId } = useParams<{ orgSlug: string; employeeId: string }>();
  return <EmployeeDetail orgSlug={orgSlug} employeeId={employeeId} />;
}
