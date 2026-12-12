import type { Metadata } from 'next';
import { EventFollowUps } from '@/components/organizer/follow-ups';

export const metadata: Metadata = { title: 'Waiting list and unpaid checkouts' };

export default async function OrganizerEventFollowUpsPage(props: {
  params: Promise<{ eventId: string }>;
}) {
  const params = await props.params;
  return <EventFollowUps eventId={params.eventId} />;
}
