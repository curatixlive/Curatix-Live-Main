import { api } from '@/lib/api/client';

/** Organiser posts (Phase 2). Mirrors `apps/community/post_selectors.py`. */

export type PostMedia = {
  id: string;
  kind: string;
  url: string;
  thumbnail_url: string;
  alt_text: string;
  position: number;
};

export type PostComment = {
  id: string;
  body: string;
  created_at: string;
  author: string;
  is_organizer: boolean;
};

export type PostStatus = 'draft' | 'published' | 'hidden' | 'archived';

export type CommunityPost = {
  id: string;
  organization_id: string;
  body: string;
  author: string;
  /** The owner, or somebody they delegated the page to. */
  author_role?: 'organiser' | 'manager';
  is_pinned: boolean;
  published_at: string | null;
  like_count: number;
  comment_count: number;
  media: PostMedia[];
  comment_preview: PostComment[];
  /** A showcased video this post points at (null when none or withdrawn). */
  video?: {
    id: string;
    title: string;
    provider: string;
    embed_url: string;
    watch_url: string;
    thumbnail_url: string;
    is_vertical: boolean;
  } | null;
  status?: PostStatus;
  created_at?: string;
  updated_at?: string;
};

export type PostPage = {
  data: CommunityPost[];
  meta: { next: string | null; previous: string | null };
  pinned?: CommunityPost[];
};

export type CommentPage = { data: PostComment[]; meta: { next: string | null } };
export type PostsMe = { can_manage: boolean; liked_post_ids: string[] };
export type ReportReason = 'spam' | 'abuse' | 'misleading' | 'inappropriate' | 'other';

export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: 'spam', label: 'Spam or scam' },
  { value: 'abuse', label: 'Abusive or hateful' },
  { value: 'misleading', label: 'Misleading or fraudulent' },
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'other', label: 'Something else' },
];

export const POST_BODY_MAX = 2000;
export const COMMENT_BODY_MAX = 500;
export const POST_MEDIA_MAX = 6;

const org = (id: string) => `/organizations/${encodeURIComponent(id)}`;
const post = (id: string) => `/community/posts/${encodeURIComponent(id)}`;

export function fetchPosts(organizationId: string, cursor?: string | null): Promise<PostPage> {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return api.get<PostPage>(`${org(organizationId)}/posts${qs}`, { auth: false });
}

export const fetchPostsMe = (organizationId: string, ids: string[]) =>
  api.get<PostsMe>(`${org(organizationId)}/posts/me?ids=${ids.join(',')}`);

export const likePost = (id: string) =>
  api.put<{ liked: boolean; like_count: number }>(`${post(id)}/like`);
export const unlikePost = (id: string) =>
  api.delete<{ liked: boolean; like_count: number }>(`${post(id)}/like`);

export function fetchComments(id: string, cursor?: string | null): Promise<CommentPage> {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return api.get<CommentPage>(`${post(id)}/comments${qs}`, { auth: false });
}
export const createComment = (id: string, body: string) =>
  api.post<PostComment>(`${post(id)}/comments`, { body });
export const deleteComment = (id: string) =>
  api.delete<void>(`/community/comments/${encodeURIComponent(id)}`);

export const reportPost = (id: string, reason: ReportReason, description: string) =>
  api.post<{ reported: boolean; already_reported: boolean }>(`${post(id)}/report`, {
    reason,
    description,
  });
export const reportComment = (id: string, reason: ReportReason, description: string) =>
  api.post<{ reported: boolean; already_reported: boolean }>(
    `/community/comments/${encodeURIComponent(id)}/report`,
    { reason, description },
  );

// ── organiser management ────────────────────────────────────────────────────
export function fetchManagedPosts(
  organizationId: string,
  opts: { cursor?: string | null; status?: PostStatus } = {},
): Promise<PostPage> {
  const q = new URLSearchParams();
  if (opts.cursor) q.set('cursor', opts.cursor);
  if (opts.status) q.set('status', opts.status);
  const qs = q.toString() ? `?${q}` : '';
  return api.get<PostPage>(`${org(organizationId)}/posts/manage${qs}`);
}
export const createPost = (
  organizationId: string,
  body: string,
  publish: boolean,
  videoId?: string | null,
) =>
  api.post<CommunityPost>(`${org(organizationId)}/posts/manage`, {
    body,
    publish,
    ...(videoId ? { video_id: videoId } : {}),
  });
export const updatePost = (id: string, body: string) =>
  api.patch<CommunityPost>(`${post(id)}/manage`, { body });
export const deletePost = (id: string) => api.delete<void>(`${post(id)}/manage`);
export const postAction = (id: string, action: 'publish' | 'archive' | 'pin' | 'unpin') =>
  api.post<CommunityPost>(`${post(id)}/${action}`);
export function uploadPostImage(id: string, image: File, altText: string): Promise<PostMedia> {
  const form = new FormData();
  form.append('image', image);
  form.append('alt_text', altText);
  return api.post<PostMedia>(`${post(id)}/media`, form);
}
export const deletePostMedia = (id: string) =>
  api.delete<void>(`/community/media/${encodeURIComponent(id)}`);

export const setFollowPostAlerts = (organizationId: string, notifyPosts: boolean) =>
  api.patch<{ notify_posts: boolean }>(`${org(organizationId)}/follow`, {
    notify_posts: notifyPosts,
  });

// ── platform moderation ─────────────────────────────────────────────────────
export type PostReportRow = {
  id: string;
  reason: ReportReason;
  description: string;
  status: 'open' | 'actioned' | 'dismissed';
  created_at: string;
  reporter_email: string;
  post: {
    id: string;
    body: string;
    status: PostStatus;
    organization_id: string;
    organization_name: string;
  };
};
export type CommentReportRow = {
  id: string;
  reason: ReportReason;
  description: string;
  status: 'open' | 'actioned' | 'dismissed';
  created_at: string;
  reporter_email: string;
  comment: { id: string; body: string; status: string; post_id: string; organization_name: string };
};
export const fetchPostReports = (status: string) =>
  api.get<{ data: PostReportRow[] }>(`/admin/community/post-reports?status=${status}`);
export const fetchCommentReports = (status: string) =>
  api.get<{ data: CommentReportRow[] }>(`/admin/community/comment-reports?status=${status}`);
export const resolvePostReport = (id: string, action: 'hide' | 'dismiss' | 'restore') =>
  api.post<void>(`/admin/community/post-reports/${encodeURIComponent(id)}`, { action });
export const resolveCommentReport = (id: string, action: 'hide' | 'dismiss' | 'restore') =>
  api.post<void>(`/admin/community/comment-reports/${encodeURIComponent(id)}`, { action });
