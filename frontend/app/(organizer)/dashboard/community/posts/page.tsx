import type { Metadata } from 'next';
import { PostsSection } from '@/components/community/dashboard/posts-section';

export const metadata: Metadata = { title: 'Community · Posts' };

export default function Page() {
  return <PostsSection />;
}
