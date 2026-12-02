'use client';

import { useParams } from 'next/navigation';
import { MeetingList } from '../../../../../../features/meetings/meeting-list';

export default function ProjectMeetingsPage() {
  const { orgSlug, projectKey } = useParams<{ orgSlug: string; projectKey: string }>();
  return <MeetingList orgSlug={orgSlug} projectKey={projectKey} />;
}
