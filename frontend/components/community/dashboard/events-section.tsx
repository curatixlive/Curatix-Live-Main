'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  FEATURED_EVENTS_MAX,
  fetchFeaturedCandidates,
  setFeaturedEvents,
} from '@/lib/api/community-dashboard';
import { errorMessage } from '@/lib/api/errors';
import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';

const fmt = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/**
 * Pin up to three of your upcoming public events to the top of your page.
 *
 * The events are the same rows the rest of the platform sells — nothing is
 * copied — so a pinned event that stops being public simply drops off.
 */
export function EventsSection() {
  const org = useCommunityOrg();
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['community', 'featured', org.id],
    queryFn: async () => (await fetchFeaturedCandidates(org.id)).data,
  });
  const save = useMutation({
    mutationFn: (ids: string[]) => setFeaturedEvents(org.id, ids),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['community', 'featured', org.id] }),
  });

  const rows = list.data ?? [];
  const pinned = rows.filter((r) => r.is_featured).map((r) => r.id);
  const toggle = (id: string) =>
    save.mutate(pinned.includes(id) ? pinned.filter((p) => p !== id) : [...pinned, id]);
  const move = (id: string, dir: -1 | 1) => {
    const i = pinned.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= pinned.length) return;
    const next = [...pinned];
    [next[i], next[j]] = [next[j]!, next[i]!];
    save.mutate(next);
  };

  return (
    <Panel
      title="Featured events"
      subtitle={`Pinned events lead your page's upcoming list. ${pinned.length} of ${FEATURED_EVENTS_MAX} used.`}
    >
      {list.isPending ? (
        <Skeleton className="m-card h-40" />
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No upcoming public events"
          body="Publish an event and it can be featured here."
        />
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => {
            const full = pinned.length >= FEATURED_EVENTS_MAX && !r.is_featured;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-3 p-card">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-semibold">{r.title}</p>
                  <p className="text-caption text-muted-foreground">{fmt(r.starts_at)}</p>
                </div>
                {r.is_featured ? (
                  <div className="flex gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Move ${r.title} up`}
                      disabled={pinned.indexOf(r.id) === 0 || save.isPending}
                      onClick={() => move(r.id, -1)}
                    >
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Move ${r.title} down`}
                      disabled={pinned.indexOf(r.id) === pinned.length - 1 || save.isPending}
                      onClick={() => move(r.id, 1)}
                    >
                      <ArrowDown className="size-4" />
                    </Button>
                  </div>
                ) : null}
                <Button
                  size="sm"
                  variant={r.is_featured ? 'outline' : 'primary'}
                  disabled={full || save.isPending}
                  aria-pressed={r.is_featured}
                  onClick={() => toggle(r.id)}
                >
                  {r.is_featured ? 'Unfeature' : full ? 'Limit reached' : 'Feature'}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {save.isError ? (
        <p role="alert" className="px-card pb-card text-body-sm font-medium">
          {errorMessage(save.error)}
        </p>
      ) : null}
    </Panel>
  );
}
