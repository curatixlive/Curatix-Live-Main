import { PhotoManager } from '@/components/performer/photo-manager';

export const metadata = { title: 'Photos' };

export default async function PhotosPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <PhotoManager performerId={params.id} />;
}
