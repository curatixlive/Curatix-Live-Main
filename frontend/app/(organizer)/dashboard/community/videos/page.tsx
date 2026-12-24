import type { Metadata } from 'next';
import { VideosSection } from '@/components/community/dashboard/videos-section';

export const metadata: Metadata = { title: 'Community · Videos' };

export default function Page() {
  return <VideosSection />;
}
