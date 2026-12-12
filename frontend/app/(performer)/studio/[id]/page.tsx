import { StudioHome } from '@/components/performer/studio-home';

export const metadata = { title: 'Overview' };

export default async function StudioHomePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <StudioHome performerId={params.id} />;
}
