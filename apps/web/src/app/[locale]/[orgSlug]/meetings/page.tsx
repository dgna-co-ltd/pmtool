'use client';

import { useParams } from 'next/navigation';
import { MeetingList } from '../../../../features/meetings/meeting-list';

export default function MeetingsPage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  return <MeetingList orgSlug={orgSlug} />;
}
