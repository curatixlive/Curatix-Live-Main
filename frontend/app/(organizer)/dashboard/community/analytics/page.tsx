import type { Metadata } from 'next';
import { AnalyticsSection } from '@/components/community/dashboard/analytics-section';

export const metadata: Metadata = { title: 'Community · Analytics' };

export default function Page() {
  return <AnalyticsSection />;
}
