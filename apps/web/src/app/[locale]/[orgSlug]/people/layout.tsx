'use client';

import { useParams } from 'next/navigation';
import { HrShell } from '../../../../features/hr/hr-shell';

export default function PeopleLayout({ children }: { children: React.ReactNode }) {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  return <HrShell orgSlug={orgSlug}>{children}</HrShell>;
}
