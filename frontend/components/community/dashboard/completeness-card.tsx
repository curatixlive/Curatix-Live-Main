'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Check, Circle } from 'lucide-react';
import { fetchCompleteness } from '@/lib/api/community-dashboard';
import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';

const HREF = {
  profile: '/dashboard/community',
  posts: '/dashboard/community/posts',
  videos: '/dashboard/community/videos',
  team: '/dashboard/community/team',
} as const;

/** A checklist of real facts about the page; the percentage is just done / total. */
export function CompletenessCard() {
  const org = useCommunityOrg();
  const q = useQuery({
    queryKey: ['community', 'completeness', org.id],
    queryFn: () => fetchCompleteness(org.id),
  });
  return (
    <Panel
      title="Profile strength"
      subtitle="Each item is something a follower can actually see on your page."
    >
      {q.isPending ? (
        <Skeleton className="m-card h-40" />
      ) : q.isError ? (
        <ErrorState onRetry={() => q.refetch()} />
      ) : (
        <div className="flex flex-col gap-3 p-card">
          <div className="flex items-center gap-3">
            <div
              role="progressbar"
              aria-label="Profile strength"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={q.data.percent}
              className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full bg-primary" style={{ width: `${q.data.percent}%` }} />
            </div>
            <span className="text-body-sm font-semibold tabular-nums">
              {q.data.done} of {q.data.total}
            </span>
          </div>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {q.data.items.map((i) => (
              <li key={i.id} className="flex items-center gap-2 text-body-sm">
                {i.done ? (
                  <Check className="size-4 text-primary" aria-label="Done" />
                ) : (
                  <Circle className="size-4 text-muted-foreground" aria-label="To do" />
                )}
                {i.done ? (
                  <span className="text-muted-foreground">{i.label}</span>
                ) : (
                  <Link
                    href={HREF[i.section]}
                    className="font-medium underline-offset-2 hover:underline"
                  >
                    {i.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
