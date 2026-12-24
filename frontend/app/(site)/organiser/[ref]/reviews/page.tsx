import { notFound } from 'next/navigation';
import { ProfileBody, ReviewsSection } from '@/components/community/profile/sections';
import { loadCommunity } from '@/lib/community/load';
import { parseOrganiserRef } from '@/lib/community/ref';

export const revalidate = 60;

export default async function OrganiserReviews(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  return (
    <ProfileBody>
      {data.reviews.count === 0 ? (
        <p className="text-body text-muted-foreground">
          No reviews yet. They appear here after people who attended an event rate it.
        </p>
      ) : null}
      <ReviewsSection reviews={data.reviews} organizationId={data.organization.id} />
    </ProfileBody>
  );
}
