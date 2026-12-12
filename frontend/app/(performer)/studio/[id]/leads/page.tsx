import { LeadsInbox } from '@/components/performer/leads';

export const metadata = { title: 'Leads' };

export default async function LeadsPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <LeadsInbox performerId={params.id} />;
}
