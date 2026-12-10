'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchEventRows, fetchOwnerEventDetail } from '@/lib/api/organizer';

/**
 * What the organiser typed into their most recent event, offered as a ghost
 * suggestion in the create form: Tab accepts it, typing replaces it. Nothing
 * is ever written into the draft until they press Tab, so an untouched field
 * stays empty and still fails validation like any other empty field.
 */
export type LastEventSuggestions = {
  title?: string;
  description?: string;
  shortDescription?: string;
};

export function useLastEventSuggestions(enabled = true): LastEventSuggestions {
  const query = useQuery({
    queryKey: ['organizer', 'last-event-suggestions'],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<LastEventSuggestions> => {
      const page = await fetchEventRows({});
      const latest = page.data[0];
      if (!latest) return {};
      const detail = await fetchOwnerEventDetail(latest.id).catch(() => null);
      return {
        title: latest.title,
        description: detail?.description || undefined,
        shortDescription: detail?.short_description || undefined,
      };
    },
  });
  return query.data ?? {};
}
