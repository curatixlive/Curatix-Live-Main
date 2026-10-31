'use client';

import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  fetchMyPerformer,
  fetchMyPerformers,
  fetchPerformerReadiness,
  type OwnerPerformer,
} from '@/lib/api/performers';
import { cursorFromNextLink } from '@/lib/api/events';

/**
 * The Performer Studio's reads, and everything derived from them.
 *
 * Hire a Band is admin-mediated: customers' requests go to the Curatix team,
 * who contact the act directly. There are no leads or quotes to read, so the
 * studio only reads the act and its readiness.
 */

export const performerKeys = {
  all: ['performer'] as const,
  list: () => ['performer', 'list'] as const,
  detail: (id: string) => ['performer', 'detail', id] as const,
  readiness: (id: string) => ['performer', 'readiness', id] as const,
};

export function useMyActs() {
  return useInfiniteQuery({
    queryKey: performerKeys.list(),
    queryFn: ({ pageParam }) => fetchMyPerformers({ cursor: pageParam ?? undefined }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => cursorFromNextLink(last.meta.next),
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
}

export function useAct(performerId: string | null) {
  return useQuery({
    queryKey: performerKeys.detail(performerId ?? ''),
    queryFn: () => fetchMyPerformer(performerId as string),
    enabled: Boolean(performerId),
    staleTime: 0,
  });
}

export function useReadiness(performerId: string | null) {
  return useQuery({
    queryKey: performerKeys.readiness(performerId ?? ''),
    queryFn: () => fetchPerformerReadiness(performerId as string),
    enabled: Boolean(performerId),
    staleTime: 0,
  });
}

/** Invalidate everything one write could have moved. Coarse on purpose. */
export function useInvalidatePerformer() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: performerKeys.all });
}

/**
 * Today, as the calendar date the performer is standing in.
 *
 * A gig date is a plain `YYYY-MM-DD` — a DAY, not a moment — so the comparison
 * has to be date-to-date. Parsing one with `Date.parse` gives UTC midnight,
 * which west of UTC is BEFORE the local day began: a gig happening tonight
 * would have been filed under "performed". Comparing the strings sidesteps the
 * timezone entirely, and ISO dates already sort lexicographically.
 */
export function todayLocal(now = new Date()): string {
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** A gig is over only once its DAY is. Today still counts as upcoming. */
export function isPastDay(date: string, today: string = todayLocal()): boolean {
  return date.slice(0, 10) < today;
}

/**
 * A `YYYY-MM-DD` as a local Date, for display.
 *
 * `new Date('2026-07-29')` is UTC midnight, so anywhere west of UTC it renders
 * as the 28th — a gig shown on the wrong day. Building from the parts pins it
 * to the local calendar, which is the only calendar the performer has.
 */
export function parseDayLocal(date: string): Date {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

/* --------------------------------------------------------- profile state */

/**
 * What the studio should say about where this profile stands.
 *
 * Six states, all stored — the moderation workflow the marketplace already
 * runs, surfaced in the owner's own words rather than as an enum.
 */
export type ProfileState = {
  label: string;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
  detail: string;
  /** What the owner should do next, if anything. */
  action: string | null;
};

export function profileState(act: OwnerPerformer): ProfileState {
  switch (act.status) {
    case 'draft':
      return {
        label: 'Draft',
        tone: 'neutral',
        detail: 'Only you can see this. It is not in the marketplace and cannot receive briefs.',
        action: 'Finish it and submit for review',
      };
    case 'pending_review':
      return {
        label: 'In review',
        tone: 'info',
        detail:
          'Someone at Curatix is looking at it. Nothing is needed from you — we will email when there is a decision.',
        action: null,
      };
    case 'rejected':
      return {
        label: 'Changes needed',
        tone: 'danger',
        detail:
          act.moderation_note || 'No reason was recorded. Contact support if this looks wrong.',
        action: 'Make the changes and resubmit',
      };
    case 'live':
      return {
        label: 'Live',
        tone: 'success',
        detail: 'Listed in the marketplace and receiving briefs.',
        action: null,
      };
    case 'paused':
      return {
        label: 'Paused',
        tone: 'warning',
        detail:
          'Hidden from the marketplace and not receiving new briefs. Bookings you already have are unaffected.',
        action: 'Resume when you are taking work again',
      };
    default:
      return {
        label: 'Archived',
        tone: 'neutral',
        detail: 'Retired. It is not listed and cannot be resumed from here.',
        action: null,
      };
  }
}

/**
 * The public profile, built from the OWNER's payload.
 *
 * This is what makes the preview a real preview rather than a second
 * implementation: the same `PerformerProfile` component the marketplace
 * renders, fed the same shape, from data the owner can see before anyone else
 * can. The public endpoint 404s for a draft, so mapping here is the only way
 * to preview one at all.
 */
export function toPublicShape(act: OwnerPerformer) {
  return {
    id: act.id,
    stage_name: act.stage_name,
    performer_type: act.performer_type,
    tagline: act.tagline,
    city: act.city,
    travel_radius_km: act.travel_radius_km,
    base_price_minor: act.base_price_minor,
    genres: act.genres,
    languages: act.languages,
    experience_years: act.experience_years,
    is_featured: act.is_featured,
    organization_id: act.organization_id,
    organization_name: act.organization_name,
    verified_level: act.verified_level,
    photo_url: act.photos[0]?.url ?? '',
    photo_alt: act.photos[0]?.alt_text ?? '',
    bio: act.bio,
    occasions: act.occasions,
    typical_set_minutes: act.typical_set_minutes,
    website_url: act.website_url,
    instagram_url: act.instagram_url,
    youtube_url: act.youtube_url,
    created_at: act.created_at,
    photos: act.photos,
  };
}
