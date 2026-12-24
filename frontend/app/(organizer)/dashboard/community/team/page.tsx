import type { Metadata } from 'next';
import { TeamSection } from '@/components/community/dashboard/team-section';

export const metadata: Metadata = { title: 'Community · Team' };

export default function Page() {
  return <TeamSection />;
}
