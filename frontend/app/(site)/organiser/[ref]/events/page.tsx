import { notFound } from 'next/navigation';
import { PastSection, ProfileBody, UpcomingSection } from '@/components/community/profile/sections';
import { loadCommunity } from '@/lib/community/load';
import { parseOrganiserRef } from '@/lib/community/ref';

export const revalidate = 60;

export default async function OrganiserEvents(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  const none = !data.upcoming_events.length && !data.past_events.length;
  return (
    <ProfileBody>
      {none ? (
        <p className="text-body text-muted-foreground">
          Nothing on sale right now. Follow {data.organization.name} to hear when they announce
          something.
        </p>
      ) : null}
      <UpcomingSection events={data.upcoming_events} />
      <PastSection events={data.past_events} title="Previous events" />
    </ProfileBody>
  );
}
