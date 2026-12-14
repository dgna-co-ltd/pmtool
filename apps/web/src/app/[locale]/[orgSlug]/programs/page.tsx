'use client';

import { useParams } from 'next/navigation';
import { ProgramList } from '../../../../features/programs/program-list';

export default function ProgramsPage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  return <ProgramList orgSlug={orgSlug} />;
}
