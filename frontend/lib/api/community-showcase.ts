import { api } from '@/lib/api/client';

/** Phase 3: showcased videos, the public team page and review replies. */

export type ShowcaseVideo = {
  id: string;
  title: string;
  description: string;
  provider: 'youtube' | 'vimeo';
  embed_url: string;
  watch_url: string;
  thumbnail_url: string;
  is_vertical: boolean;
  category: string;
  is_featured: boolean;
  event: { id: string; title: string; slug: string } | null;
};

export type TeamMember = {
  id: string;
  name: string;
  role: string;
  bio: string;
  photo_url: string;
  photo_alt: string;
};

export const VIDEO_CATEGORIES: Record<string, string> = {
  highlight: 'Event highlight',
  trailer: 'Trailer',
  interview: 'Interview',
  behind_the_scenes: 'Behind the scenes',
  other: 'Other',
};

const org = (id: string) => `/organizations/${encodeURIComponent(id)}`;

export const fetchVideos = (organizationId: string) =>
  api.get<{ data: ShowcaseVideo[] }>(`${org(organizationId)}/videos`, {
    auth: false,
    next: { revalidate: 60 },
  });

export const fetchTeam = (organizationId: string) =>
  api.get<{ data: TeamMember[] }>(`${org(organizationId)}/community-team`, {
    auth: false,
    next: { revalidate: 60 },
  });

/** Never throws: a tab count must not take the whole profile down. */
export async function fetchVideosSafe(organizationId: string): Promise<ShowcaseVideo[]> {
  try {
    return (await fetchVideos(organizationId)).data ?? [];
  } catch {
    return [];
  }
}
export async function fetchTeamSafe(organizationId: string): Promise<TeamMember[]> {
  try {
    return (await fetchTeam(organizationId)).data ?? [];
  } catch {
    return [];
  }
}

export const respondToReview = (reviewId: string, body: string) =>
  api.put<{ body: string; created_at: string }>(
    `/community/reviews/${encodeURIComponent(reviewId)}/response`,
    { body },
  );
export const removeReviewResponse = (reviewId: string) =>
  api.delete<void>(`/community/reviews/${encodeURIComponent(reviewId)}/response`);
export const reportReview = (reviewId: string, reason: string, description: string) =>
  api.post<{ reported: boolean; already_reported: boolean }>(
    `/community/reviews/${encodeURIComponent(reviewId)}/report`,
    { reason, description },
  );

// ── platform moderation ─────────────────────────────────────────────────────
export type ReviewReportRow = {
  id: string;
  reason: string;
  description: string;
  status: 'open' | 'actioned' | 'dismissed';
  created_at: string;
  reporter_email: string;
  review: {
    id: string;
    rating: number;
    body: string;
    status: string;
    event_title: string;
    organization_name: string;
  };
};
export type TeamQueueRow = TeamMember & {
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason: string;
  organization_name: string;
  created_at: string;
};
export const fetchReviewReports = (status: string) =>
  api.get<{ data: ReviewReportRow[] }>(`/admin/community/review-reports?status=${status}`);
export const resolveReviewReport = (id: string, action: 'hide' | 'dismiss') =>
  api.post<void>(`/admin/community/review-reports/${encodeURIComponent(id)}`, { action });
export const fetchTeamQueue = (status: string) =>
  api.get<{ data: TeamQueueRow[] }>(`/admin/community/team?status=${status}`);
export const decideTeamMember = (id: string, approve: boolean, reason = '') =>
  api.post<TeamQueueRow>(`/admin/community/team/${encodeURIComponent(id)}`, { approve, reason });
