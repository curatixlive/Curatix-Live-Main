import type { Metadata } from 'next';
import { EventsSection } from '@/components/community/dashboard/events-section';

export const metadata: Metadata = { title: 'Community · Events' };

export default function Page() {
  return <EventsSection />;
}
