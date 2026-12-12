import { AdminEventAnalytics } from '@/components/admin/event-analytics';

export default async function AdminEventAnalyticsPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <AdminEventAnalytics eventId={params.id} />;
}
