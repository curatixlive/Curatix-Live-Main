import { ProfilePreview } from '@/components/performer/profile-preview';

export const metadata = { title: 'Preview' };

export default async function PreviewPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <ProfilePreview performerId={params.id} />;
}
