'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchCommunity } from '@/lib/api/community';
import { errorMessage } from '@/lib/api/errors';
import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { ReviewsSection } from '@/components/community/profile/sections';
import { EmptyState, ErrorState, Skeleton } from '@/components/organizer/primitives';

/**
 * Reviews, with the reply and report controls switched on. This is the same
 * section the public page draws — so a manager sees exactly what attendees see,
 * with the response already under each review.
 *
 * There is no "remove review" here, by design: an organiser can answer a review
 * or report it, and only a platform moderator can hide one.
 */
export function ReviewsManager() {
  const org = useCommunityOrg();
  const page = useQuery({
    queryKey: ['community', 'reviews', org.id],
    queryFn: () => fetchCommunity(org.id),
    staleTime: 0,
  });
  if (page.isPending) return <Skeleton className="h-64 w-full" />;
  if (page.isError)
    return <ErrorState message={errorMessage(page.error)} onRetry={() => page.refetch()} />;
  if (page.data.reviews.count === 0)
    return (
      <EmptyState
        title="No reviews yet"
        body="They appear here after people who attended one of your events rate it."
      />
    );
  return <ReviewsSection reviews={page.data.reviews} organizationId={org.id} />;
}
