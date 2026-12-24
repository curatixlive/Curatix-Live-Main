import { api } from '@/lib/api/client';
import type { ShowcaseVideo, TeamMember } from '@/lib/api/community-showcase';

/** Phase 4: the organiser's community dashboard. Everything here is private. */

const org = (id: string) => `/organizations/${encodeURIComponent(id)}`;

// ── completeness ────────────────────────────────────────────────────────────
export type CompletenessItem = {
  id: string;
  label: string;
  done: boolean;
  section: 'profile' | 'posts' | 'videos' | 'team';
};
export type Completeness = {
  percent: number;
  done: number;
  total: number;
  items: CompletenessItem[];
};
export const fetchCompleteness = (organizationId: string) =>
  api.get<Completeness>(`${org(organizationId)}/community/completeness`);

// ── analytics ───────────────────────────────────────────────────────────────
export const ANALYTICS_RANGES = [7, 30, 90] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export type CommunityAnalytics = {
  range_days: number;
  window_start: string;
  window_end: string;
  /** First day a counter row exists, or null when nothing has been recorded. */
  recorded_since: string | null;
  covers_full_window: boolean;
  estimated: {
    /** Null = nothing recorded (unavailable), never 0. */
    profile_visits: number | null;
    video_plays: number | null;
    series: { date: string; profile_visits: number; video_plays: number }[];
    note: string;
  };
  exact: {
    followers_total: number;
    followers_gained: number;
    posts_published: number;
    likes_received: number;
    comments_received: number;
    reviews_received: number;
  };
  unavailable: Record<string, string>;
};
export const fetchAnalytics = (organizationId: string, days: AnalyticsRange) =>
  api.get<CommunityAnalytics>(`${org(organizationId)}/community/analytics?days=${days}`);

// ── delegation ──────────────────────────────────────────────────────────────
export type CommunityManagerRow = {
  id: string;
  name: string;
  email: string;
  granted_by: string;
  granted_at: string;
};
export type ManagedOrganization = { id: string; name: string; slug: string; logo_url: string };
export const fetchManagedOrganizations = () =>
  api.get<{ data: ManagedOrganization[] }>('/community/managed-organizations');
export const fetchManagers = (organizationId: string) =>
  api.get<{ data: CommunityManagerRow[] }>(`${org(organizationId)}/community/managers`);
export const grantManager = (organizationId: string, email: string) =>
  api.post<{ id: string }>(`${org(organizationId)}/community/managers`, { email });
export const revokeManager = (id: string) =>
  api.delete<void>(`/community/managers/${encodeURIComponent(id)}`);

// ── pinned events ───────────────────────────────────────────────────────────
export const FEATURED_EVENTS_MAX = 3;
export type FeaturedCandidate = {
  id: string;
  title: string;
  slug: string;
  starts_at: string;
  is_featured: boolean;
  position: number | null;
};
export const fetchFeaturedCandidates = (organizationId: string) =>
  api.get<{ data: FeaturedCandidate[] }>(`${org(organizationId)}/community/featured-events`);
export const setFeaturedEvents = (organizationId: string, eventIds: string[]) =>
  api.put<{ event_ids: string[] }>(`${org(organizationId)}/community/featured-events`, {
    event_ids: eventIds,
  });

// ── videos and team (manage side) ───────────────────────────────────────────
export type ManagedVideo = ShowcaseVideo & {
  status: 'draft' | 'published' | 'archived';
  position: number;
  event_id: string | null;
};
export type ManagedTeamMember = TeamMember & {
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason: string;
  position: number;
};
export const fetchManagedVideos = (organizationId: string) =>
  api.get<{ data: ManagedVideo[] }>(`${org(organizationId)}/videos/manage`);
export const addVideo = (
  organizationId: string,
  input: { title: string; url: string; description: string; category: string; publish: boolean },
) => api.post<ManagedVideo>(`${org(organizationId)}/videos/manage`, input);
export const updateVideo = (id: string, patch: Record<string, unknown>) =>
  api.patch<ManagedVideo>(`/community/videos/${encodeURIComponent(id)}`, patch);
export const deleteVideo = (id: string) =>
  api.delete<void>(`/community/videos/${encodeURIComponent(id)}`);

export const fetchManagedTeam = (organizationId: string) =>
  api.get<{ data: ManagedTeamMember[] }>(`${org(organizationId)}/community-team/manage`);
export const addTeamMember = (
  organizationId: string,
  input: { name: string; role: string; bio: string },
) => api.post<ManagedTeamMember>(`${org(organizationId)}/community-team/manage`, input);
export const updateTeamMember = (id: string, patch: Record<string, unknown>) =>
  api.patch<ManagedTeamMember>(`/community/team/${encodeURIComponent(id)}`, patch);
export const deleteTeamMember = (id: string) =>
  api.delete<void>(`/community/team/${encodeURIComponent(id)}`);
export function uploadTeamPhoto(id: string, image: File, altText: string) {
  const form = new FormData();
  form.append('image', image);
  form.append('alt_text', altText);
  return api.post<ManagedTeamMember>(`/community/team/${encodeURIComponent(id)}/photo`, form);
}
