'use client';

import * as React from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  deletePost,
  fetchManagedPosts,
  postAction,
  type CommunityPost,
  type PostStatus,
} from '@/lib/api/community-posts';
import { errorMessage } from '@/lib/api/errors';
import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { PostComposer } from '@/components/community/posts/composer';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { EmptyState, ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';
import { ConfirmDialog } from './confirm-dialog';

const FILTERS: { value: PostStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
  { value: 'archived', label: 'Archived' },
];

export function PostsSection() {
  const org = useCommunityOrg();
  const client = useQueryClient();
  const [filter, setFilter] = React.useState<PostStatus | 'all'>('all');
  const [toDelete, setToDelete] = React.useState<CommunityPost | null>(null);
  const key = ['community', 'manage-posts', org.id, filter];

  const list = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) =>
      fetchManagedPosts(org.id, {
        cursor: pageParam,
        status: filter === 'all' ? undefined : filter,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.meta.next,
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['community', 'manage-posts', org.id] });
    void client.invalidateQueries({ queryKey: ['community', 'completeness', org.id] });
  };
  const act = useMutation({
    mutationFn: (v: { id: string; action: 'publish' | 'archive' | 'pin' | 'unpin' }) =>
      postAction(v.id, v.action),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deletePost(id),
    onSuccess: () => {
      setToDelete(null);
      refresh();
    },
  });

  const posts = list.data?.pages.flatMap((p) => p.data) ?? [];
  return (
    <div className="flex flex-col gap-stack">
      <PostComposer organizationId={org.id} onPublished={refresh} />
      <Panel
        title="Your posts"
        actions={
          <SegmentedControl
            aria-label="Filter posts"
            value={filter}
            onValueChange={setFilter}
            options={FILTERS}
          />
        }
      >
        {list.isPending ? (
          <Skeleton className="m-card h-40" />
        ) : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
        ) : posts.length === 0 ? (
          <EmptyState title="Nothing here yet" body="Posts you write appear in this list." />
        ) : (
          <ul className="divide-y divide-border">
            {posts.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 p-card">
                <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                  <span className="rounded-full bg-muted px-2 py-0.5 font-semibold capitalize text-foreground">
                    {p.status}
                  </span>
                  {p.is_pinned ? <span>Pinned</span> : null}
                  <span>
                    By {p.author}
                    {p.author_role === 'manager' ? ' (community manager)' : ''}
                  </span>
                  <span className="tabular-nums">
                    {p.like_count} likes · {p.comment_count} comments
                  </span>
                </div>
                <p className="line-clamp-3 whitespace-pre-wrap text-body-sm">{p.body}</p>
                <div className="flex flex-wrap gap-2">
                  {p.status !== 'published' ? (
                    <Button size="sm" onClick={() => act.mutate({ id: p.id, action: 'publish' })}>
                      Publish
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          act.mutate({ id: p.id, action: p.is_pinned ? 'unpin' : 'pin' })
                        }
                      >
                        {p.is_pinned ? 'Unpin' : 'Pin'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => act.mutate({ id: p.id, action: 'archive' })}
                      >
                        Archive
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setToDelete(p)}>
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {act.isError ? (
          <p role="alert" className="px-card pb-card text-body-sm font-medium">
            {errorMessage(act.error)}
          </p>
        ) : null}
        {list.hasNextPage ? (
          <div className="p-card">
            <Button
              variant="outline"
              loading={list.isFetchingNextPage}
              onClick={() => list.fetchNextPage()}
            >
              Load more
            </Button>
          </div>
        ) : null}
      </Panel>
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this post?"
        description="Its likes and comments go with it. Followers who were already emailed keep the email."
        confirmLabel="Delete post"
        pending={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </div>
  );
}
