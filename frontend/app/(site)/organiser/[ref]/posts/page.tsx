import { notFound } from 'next/navigation';
import { PostFeed } from '@/components/community/posts/post-feed';
import { ProfileBody, ProfileSection } from '@/components/community/profile/sections';
import { SITE_URL } from '@/lib/seo/metadata';
import { loadCommunity } from '@/lib/community/load';
import { organiserPath, parseOrganiserRef } from '@/lib/community/ref';

export const revalidate = 60;

export async function generateMetadata(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) return {};
  const base = organiserPath(data.organization);
  return {
    title: `Posts from ${data.organization.name}`,
    alternates: { canonical: `${SITE_URL}${base}/posts` },
  };
}

/** Updates the organiser has published to their followers. */
export default async function OrganiserPosts(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  const org = data.organization;
  return (
    <ProfileBody>
      <ProfileSection id="posts" title="Posts" kicker="Updates">
        <PostFeed
          organizationId={org.id}
          organizationName={org.name}
          pagePath={`${organiserPath(org)}/posts`}
          siteOrigin={SITE_URL}
        />
      </ProfileSection>
    </ProfileBody>
  );
}
