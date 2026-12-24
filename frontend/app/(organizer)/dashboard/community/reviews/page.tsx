import type { Metadata } from 'next';
import { ReviewsManager } from '@/components/community/dashboard/reviews-section';

export const metadata: Metadata = { title: 'Community · Reviews' };

export default function Page() {
  return <ReviewsManager />;
}
