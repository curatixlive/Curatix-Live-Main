import { notFound } from 'next/navigation';
import { IntroSection, ProfileBody } from '@/components/community/profile/sections';
import { loadCommunity } from '@/lib/community/load';
import { parseOrganiserRef } from '@/lib/community/ref';

export const revalidate = 60;

export default async function OrganiserAbout(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  const org = data.organization;
  const has = org.bio || org.website || org.facebook || org.established_year;
  return (
    <ProfileBody>
      {has ? (
        <IntroSection org={org} full />
      ) : (
        <p className="text-body text-muted-foreground">
          {org.name} has not added an about section yet.
        </p>
      )}
    </ProfileBody>
  );
}
