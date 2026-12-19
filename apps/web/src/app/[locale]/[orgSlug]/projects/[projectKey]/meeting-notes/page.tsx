'use client';

import { useParams } from 'next/navigation';
import { ProjectMeetingNotes } from '../../../../../../features/meetings/project-meeting-notes';

export default function ProjectMeetingNotesPage() {
  const { orgSlug, projectKey } = useParams<{ orgSlug: string; projectKey: string }>();
  return <ProjectMeetingNotes orgSlug={orgSlug} projectKey={projectKey} />;
}
