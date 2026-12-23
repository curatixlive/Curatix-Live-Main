import { notFound } from 'next/navigation';
import { CommunityForum } from '@/components/community/forum';
import { ProfileBody, ProfileSection } from '@/components/community/profile/sections';
import { loadCommunity } from '@/lib/community/load';
import { organiserPath, parseOrganiserRef } from '@/lib/community/ref';

export const revalidate = 60;

/** The existing discussion forum, unchanged, under the new URL. */
export default async function OrganiserForum(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  const org = data.organization;
  return (
    <ProfileBody>
      <ProfileSection id="discussion" title="Discussion forum" kicker="Community">
        <CommunityForum
          organizationId={org.id}
          organizationName={org.name}
          returnTo={`${organiserPath(org)}/forum`}
        />
      </ProfileSection>
    </ProfileBody>
  );
}
