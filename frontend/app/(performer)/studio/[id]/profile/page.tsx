import { ProfileEditor } from '@/components/performer/profile-editor';

export const metadata = { title: 'Profile' };

export default async function ProfilePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <ProfileEditor performerId={params.id} />;
}
