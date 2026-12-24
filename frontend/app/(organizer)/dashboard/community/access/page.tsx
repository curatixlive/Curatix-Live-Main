import type { Metadata } from 'next';
import { AccessSection } from '@/components/community/dashboard/access-section';

export const metadata: Metadata = { title: 'Community · Access' };

export default function Page() {
  return <AccessSection />;
}
