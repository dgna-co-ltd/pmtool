'use client';

import { useParams } from 'next/navigation';
import { ProgramDetail } from '../../../../../features/programs/program-detail';

export default function ProgramPage() {
  const { orgSlug, programKey } = useParams<{ orgSlug: string; programKey: string }>();
  return <ProgramDetail orgSlug={orgSlug} programKey={programKey} />;
}
