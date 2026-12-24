'use client';

import * as React from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Flag, Trash2 } from 'lucide-react';
import {
  COMMENT_BODY_MAX,
  createComment,
  deleteComment,
  fetchComments,
  reportComment,
  type CommunityPost,
  type PostComment,
} from '@/lib/api/community-posts';
import { cursorFromNextLink } from '@/lib/api/events';
import { errorMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-provider';
import { AuthSheet } from '@/components/auth/auth-sheet';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ReportDialog } from './report-dialog';
import { timeAgo } from './time';

/** The comment thread under one post: flat, newest first, loaded on demand. */
export function Comments({
  post,
  canModerate,
  returnTo,
  onCount,
}: {
  post: CommunityPost;
  canModerate: boolean;
  returnTo: string;
  onCount: (delta: number) => void;
}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ['post-comments', post.id];
  const [text, setText] = React.useState('');
  const [authOpen, setAuthOpen] = React.useState(false);
  const [reporting, setReporting] = React.useState<PostComment | null>(null);

  const list = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => fetchComments(post.id, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => cursorFromNextLink(last.meta.next),
    staleTime: 10_000,
  });

  const add = useMutation({
    mutationFn: () => createComment(post.id, text.trim()),
    onSuccess: () => {
      setText('');
      onCount(1);
      void client.invalidateQueries({ queryKey: key });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteComment(id),
    onSuccess: () => {
      onCount(-1);
      void client.invalidateQueries({ queryKey: key });
    },
  });

  const comments = list.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4">
      {list.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading comments">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-4/5" />
        </div>
      ) : list.isError ? (
        <p role="alert" className="text-body-sm font-medium text-foreground">
          Could not load comments.{' '}
          <button className="underline" onClick={() => list.refetch()}>
            Retry
          </button>
        </p>
      ) : comments.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          No comments yet. Start the conversation.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {comments.map((c) => (
            <li key={c.id} className="flex flex-col gap-0.5 text-body-sm">
              <div className="flex items-center gap-2">
                <span className="font-semibold">{c.author}</span>
                {c.is_organizer ? (
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-caption font-semibold text-primary">
                    Organiser
                  </span>
                ) : null}
                <time className="text-caption text-muted-foreground" dateTime={c.created_at}>
                  {timeAgo(c.created_at)}
                </time>
                <span className="ml-auto flex items-center gap-1">
                  {user ? (
                    <button
                      type="button"
                      aria-label={`Report comment by ${c.author}`}
                      className="rounded p-1 text-muted-foreground hover:bg-muted"
                      onClick={() => setReporting(c)}
                    >
                      <Flag className="size-3.5" aria-hidden />
                    </button>
                  ) : null}
                  {canModerate ? (
                    <button
                      type="button"
                      aria-label={`Delete comment by ${c.author}`}
                      className="rounded p-1 text-muted-foreground hover:bg-muted"
                      onClick={() => remove.mutate(c.id)}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  ) : null}
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => list.fetchNextPage()}
          loading={list.isFetchingNextPage}
        >
          Older comments
        </Button>
      ) : null}

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!user) return setAuthOpen(true);
          if (text.trim()) add.mutate();
        }}
      >
        <label className="sr-only" htmlFor={`c-${post.id}`}>
          Write a comment
        </label>
        <textarea
          id={`c-${post.id}`}
          rows={2}
          maxLength={COMMENT_BODY_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Add a comment' : 'Sign in to comment'}
          onFocus={() => (!user ? setAuthOpen(true) : undefined)}
          className="w-full resize-none rounded-md border border-input bg-surface px-3 py-2 text-body-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {add.isError ? (
          <p role="alert" className="text-body-sm font-medium text-foreground">
            {errorMessage(add.error)}
          </p>
        ) : null}
        <div className="flex items-center justify-between">
          <span className="text-caption text-muted-foreground">
            {text.length}/{COMMENT_BODY_MAX}
          </span>
          <Button type="submit" size="sm" disabled={!text.trim()} loading={add.isPending}>
            Comment
          </Button>
        </div>
      </form>

      <AuthSheet
        open={authOpen}
        onOpenChange={setAuthOpen}
        onAuthenticated={() => setAuthOpen(false)}
        next={returnTo}
        heading="Sign in to comment"
        subheading="Follow this organiser to join the conversation."
      />
      <ReportDialog
        open={reporting !== null}
        onOpenChange={(o) => !o && setReporting(null)}
        what="comment"
        submit={(reason, description) => reportComment(reporting!.id, reason, description)}
      />
    </div>
  );
}
