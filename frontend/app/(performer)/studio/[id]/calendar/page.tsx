import { StudioCalendar } from '@/components/performer/pipeline-calendar-analytics';

export const metadata = { title: 'Calendar' };

export default async function CalendarPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <StudioCalendar performerId={params.id} />;
}
