import { notFound } from 'next/navigation';
import {
  EmptyProfile,
  HighlightsSection,
  IntroSection,
  PastSection,
  ProfileBody,
  ReviewsSection,
  UpcomingSection,
} from '@/components/community/profile/sections';
import { loadCommunity } from '@/lib/community/load';
import { organiserPath, parseOrganiserRef } from '@/lib/community/ref';

export const revalidate = 60;

/**
 * Overview, in the order a visitor decides: who they are, what is on next,
 * then the proof — history, photographs and reviews. Posts and videos slot in
 * after "upcoming" when those features exist; a section with no data is absent.
 */
export default async function OrganiserOverview(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  const org = data.organization;
  const hasIntro = Boolean(org.bio || org.website || org.facebook || org.established_year);
  const hasAnything =
    hasIntro ||
    data.upcoming_events.length ||
    data.past_events.length ||
    data.highlights.length ||
    data.reviews.count;
  return (
    <ProfileBody>
      {!hasAnything ? <EmptyProfile name={org.name} /> : null}
      <IntroSection org={org} />
      <UpcomingSection events={data.upcoming_events} />
      <PastSection events={data.past_events} />
      <HighlightsSection highlights={data.highlights} />
      <ReviewsSection reviews={data.reviews} limit={4} moreHref={`${organiserPath(org)}/reviews`} />
    </ProfileBody>
  );
}
