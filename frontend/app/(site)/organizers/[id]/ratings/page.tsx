import { notFound } from 'next/navigation';
import { RatingsTab } from '@/components/community/community-view';
import { loadCommunity } from '@/lib/community/load';

export const revalidate = 60;

export default async function CommunityRatingsPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const data = await loadCommunity(params.id);
  if (!data) notFound();
  return <RatingsTab data={data} />;
}
