import { BookingPipeline } from '@/components/performer/pipeline-calendar-analytics';

export const metadata = { title: 'Pipeline' };

export default async function PipelinePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <BookingPipeline performerId={params.id} />;
}
