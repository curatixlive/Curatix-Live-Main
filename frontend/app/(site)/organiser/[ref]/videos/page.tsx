import { notFound } from 'next/navigation';
import { VideosGrid } from '@/components/community/videos/videos-grid';
import { ProfileBody, ProfileSection } from '@/components/community/profile/sections';
import { fetchVideosSafe } from '@/lib/api/community-showcase';
import { loadCommunity } from '@/lib/community/load';
import { parseOrganiserRef } from '@/lib/community/ref';

export const revalidate = 60;

export default async function OrganiserVideos(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  const videos = await fetchVideosSafe(data.organization.id);
  return (
    <ProfileBody>
      <ProfileSection id="videos" title="Videos" kicker="Watch">
        {videos.length === 0 ? (
          <p className="text-body text-muted-foreground">
            {data.organization.name} has not added any videos yet.
          </p>
        ) : (
          <VideosGrid organizationId={data.organization.id} videos={videos} />
        )}
      </ProfileSection>
    </ProfileBody>
  );
}
