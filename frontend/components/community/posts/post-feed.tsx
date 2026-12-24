'use client';

import * as React from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Newspaper } from 'lucide-react';
import {
  deletePost,
  fetchPosts,
  fetchPostsMe,
  setFollowPostAlerts,
  likePost,
  postAction,
  unlikePost,
  type CommunityPost,
  type PostPage,
} from '@/lib/api/community-posts';
import { cursorFromNextLink } from '@/lib/api/events';
import { fetchFollowState } from '@/lib/api/community';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/lib/auth/auth-provider';
import { AuthSheet } from '@/components/auth/auth-sheet';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Modal,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/ui/modal';
import { Skeleton } from '@/components/ui/skeleton';
import { PostComposer } from './composer';
import { PostCard } from './post-card';

/**
 * The Posts tab. The public list is shared and cacheable, so it carries
 * nothing about the viewer; which posts they liked and whether they may manage
 * the feed come from the private `/posts/me` call, made only when signed in.
 */
export function PostFeed({
  organizationId,
  organizationName,
  pagePath,
  siteOrigin,
}: {
  organizationId: string;
  organizationName: string;
  pagePath: string;
  siteOrigin: string;
}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const listKey = ['community-posts', organizationId];
  const [authOpen, setAuthOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<CommunityPost | null>(null);

  const feed = useInfiniteQuery({
    queryKey: listKey,
    queryFn: ({ pageParam }) => fetchPosts(organizationId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => cursorFromNextLink(last.meta.next),
    staleTime: 10_000,
  });

  const pages = feed.data?.pages ?? [];
  const pinned = pages[0]?.pinned ?? [];
  const posts = [...pinned, ...pages.flatMap((p) => p.data)];
  const ids = posts.map((p) => p.id);

  const me = useQuery({
    queryKey: ['community-posts-me', organizationId, ids.join(',')],
    queryFn: () => fetchPostsMe(organizationId, ids.slice(0, 50)),
    enabled: Boolean(user) && ids.length > 0,
    staleTime: 15_000,
  });
  const meBasic = useQuery({
    queryKey: ['community-posts-me', organizationId, ''],
    queryFn: () => fetchPostsMe(organizationId, []),
    enabled: Boolean(user) && ids.length === 0,
  });
  const canManage = (me.data ?? meBasic.data)?.can_manage ?? false;
  const likedSet = new Set(me.data?.liked_post_ids ?? []);

  const follow = useQuery({
    queryKey: ['follow', organizationId],
    queryFn: () => fetchFollowState(organizationId),
    enabled: Boolean(user),
    staleTime: 30_000,
  });
  async function toggleAlerts(next: boolean) {
    client.setQueryData(['follow', organizationId], (old: unknown) =>
      old ? { ...(old as object), notify_posts: next } : old,
    );
    try {
      await setFollowPostAlerts(organizationId, next);
    } catch {
      void client.invalidateQueries({ queryKey: ['follow', organizationId] });
    }
  }

  async function onLike(post: CommunityPost, next: boolean) {
    const result = await (next ? likePost(post.id) : unlikePost(post.id));
    // adopt the server's count so the number cannot drift
    client.setQueryData<{ pages: PostPage[]; pageParams: unknown[] }>(listKey, (old) =>
      old
        ? {
            ...old,
            pages: old.pages.map((pg) => ({
              ...pg,
              data: pg.data.map((p) =>
                p.id === post.id ? { ...p, like_count: result.like_count } : p,
              ),
              pinned: pg.pinned?.map((p) =>
                p.id === post.id ? { ...p, like_count: result.like_count } : p,
              ),
            })),
          }
        : old,
    );
    client.setQueryData(['community-posts-me', organizationId, ids.join(',')], (old: unknown) => {
      const prev = old as { can_manage: boolean; liked_post_ids: string[] } | undefined;
      if (!prev) return prev;
      const set = new Set(prev.liked_post_ids);
      if (result.liked) set.add(post.id);
      else set.delete(post.id);
      return { ...prev, liked_post_ids: [...set] };
    });
  }

  async function onManage(post: CommunityPost, action: 'pin' | 'unpin' | 'archive' | 'delete') {
    if (action === 'delete') return setConfirmDelete(post);
    try {
      await postAction(post.id, action);
    } finally {
      void client.invalidateQueries({ queryKey: listKey });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {follow.data?.is_following ? (
        <label className="flex items-center gap-3 self-start rounded-full border border-border px-4 py-2 text-body-sm">
          <Bell className="size-4" aria-hidden />
          Email me when {organizationName} posts
          <Switch
            checked={follow.data.notify_posts ?? true}
            onCheckedChange={toggleAlerts}
            aria-label="Email me when this organiser posts"
          />
        </label>
      ) : null}
      {canManage ? (
        <PostComposer
          organizationId={organizationId}
          onPublished={() => void client.invalidateQueries({ queryKey: listKey })}
        />
      ) : null}

      {feed.isPending ? (
        <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading posts">
          {[0, 1].map((i) => (
            <div key={i} className="flex flex-col gap-3 rounded-2xl border border-border p-6">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-48 w-full" />
            </div>
          ))}
        </div>
      ) : feed.isError ? (
        <EmptyState
          title="Could not load posts"
          description="Something went wrong on our side. Your connection may also be offline."
          action={<Button onClick={() => feed.refetch()}>Try again</Button>}
        />
      ) : posts.length === 0 ? (
        <EmptyState
          icon={<Newspaper className="size-8" />}
          title="No posts yet"
          description={
            canManage
              ? 'Your first update goes to everyone who follows you. Write it above.'
              : `${organizationName} has not posted anything yet. Follow them to hear first.`
          }
        />
      ) : (
        <ul className="flex flex-col gap-5">
          {posts.map((post) => (
            <li key={post.id}>
              <PostCard
                post={post}
                organiserName={organizationName}
                liked={likedSet.has(post.id)}
                canManage={canManage}
                returnTo={pagePath}
                shareUrl={`${siteOrigin}${pagePath}#post-${post.id}`}
                onLike={onLike}
                onRequireAuth={() => setAuthOpen(true)}
                onManage={onManage}
              />
            </li>
          ))}
        </ul>
      )}

      {feed.hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => feed.fetchNextPage()}
          loading={feed.isFetchingNextPage}
        >
          Load more
        </Button>
      ) : null}

      <AuthSheet
        open={authOpen}
        onOpenChange={setAuthOpen}
        onAuthenticated={() => setAuthOpen(false)}
        next={pagePath}
        heading="Sign in to continue"
        subheading="Sign in to like, comment or report a post."
      />
      <Modal open={confirmDelete !== null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>Delete this post?</ModalTitle>
            <ModalDescription>
              It disappears from your page for everyone. This cannot be undone from here.
            </ModalDescription>
          </ModalHeader>
          <ModalFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                const target = confirmDelete;
                setConfirmDelete(null);
                if (target) {
                  await deletePost(target.id).catch(() => undefined);
                  void client.invalidateQueries({ queryKey: listKey });
                }
              }}
            >
              Delete post
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
