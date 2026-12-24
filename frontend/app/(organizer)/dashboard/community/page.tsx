import type { Metadata } from 'next';
import { ProfileSection } from '@/components/community/dashboard/profile-section';

export const metadata: Metadata = { title: 'Community page' };

export default function OrganizerCommunityPage() {
  return <ProfileSection />;
}
