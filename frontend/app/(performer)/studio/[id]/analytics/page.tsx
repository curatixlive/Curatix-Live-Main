import { StudioAnalytics } from '@/components/performer/pipeline-calendar-analytics';

export const metadata = { title: 'Analytics' };

export default async function AnalyticsPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <StudioAnalytics performerId={params.id} />;
}
