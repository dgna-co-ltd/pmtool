'use client';

import { useParams } from 'next/navigation';
import { MeetingDetail } from '../../../../../features/meetings/meeting-detail';

export default function MeetingPage() {
  const { orgSlug, meetingId } = useParams<{ orgSlug: string; meetingId: string }>();
  return <MeetingDetail orgSlug={orgSlug} meetingId={meetingId} />;
}
