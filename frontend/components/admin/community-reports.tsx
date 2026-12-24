'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchCommentReports,
  fetchPostReports,
  resolveCommentReport,
  resolvePostReport,
} from '@/lib/api/community-posts';
import { errorMessage } from '@/lib/api/errors';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { ReviewReportList, TeamApprovalList } from './community-review-team';

type Tab = 'posts' | 'comments' | 'reviews' | 'team';
type Action = 'hide' | 'dismiss' | 'restore';

/**
 * The platform's queue for reported organiser posts and comments.
 *
 * Nothing here deletes anything: "Hide" takes content off the public page while
 * keeping the row and the report (and the audit entry the server writes), and
 * "Restore" brings it back. A dismissed report leaves the content up.
 */
export function CommunityReportQueue() {
  const [tab, setTab] = React.useState<Tab>('posts');
  const [status, setStatus] = React.useState<'open' | 'actioned' | 'dismissed'>('open');
  const client = useQueryClient();
  const key = ['admin-community-reports', tab, status];

  const list = useQuery({
    queryKey: key,
    enabled: tab === 'posts' || tab === 'comments',
    queryFn: async () =>
      tab === 'posts'
        ? (await fetchPostReports(status)).data
        : (await fetchCommentReports(status)).data,
  });

  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: Action }) =>
      tab === 'posts' ? resolvePostReport(id, action) : resolveCommentReport(id, action),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['admin-community-reports'] }),
  });

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-h2 font-bold">Community reports</h1>
        <p className="text-body-sm text-muted-foreground">
          Reported organiser posts and comments. Content stays up until you decide, and nothing is
          ever permanently deleted from here.
        </p>
      </header>
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Report type">
        {(['posts', 'comments', 'reviews', 'team'] as const).map((t) => (
          <Button
            key={t}
            role="tab"
            aria-selected={tab === t}
            size="sm"
            variant={tab === t ? 'brand' : 'outline'}
            onClick={() => {
              setTab(t);
              setStatus(t === 'team' ? ('pending' as never) : 'open');
            }}
          >
            {t === 'posts'
              ? 'Posts'
              : t === 'comments'
                ? 'Comments'
                : t === 'reviews'
                  ? 'Reviews'
                  : 'Team'}
          </Button>
        ))}
        <span className="mx-2 h-5 w-px bg-border" aria-hidden />
        {(tab === 'team'
          ? (['pending', 'approved', 'rejected'] as const)
          : (['open', 'actioned', 'dismissed'] as const)
        ).map((s) => (
          <Button
            key={s}
            size="sm"
            variant={status === s ? 'secondary' : 'ghost'}
            aria-pressed={status === s}
            onClick={() => setStatus(s as typeof status)}
            className="capitalize"
          >
            {s}
          </Button>
        ))}
      </div>

      {resolve.isError ? (
        <p role="alert" className="text-body-sm font-medium text-foreground">
          {errorMessage(resolve.error)}
        </p>
      ) : null}

      {tab === 'reviews' ? (
        <ReviewReportList status={status} />
      ) : tab === 'team' ? (
        <TeamApprovalList status={status as never} />
      ) : list.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : list.isError ? (
        <EmptyState
          title="Could not load reports"
          action={<Button onClick={() => list.refetch()}>Try again</Button>}
        />
      ) : list.data.length === 0 ? (
        <EmptyState title="Nothing here" description={`No ${status} ${tab} reports.`} />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((row) => {
            const isPost = 'post' in row;
            const body = isPost ? row.post.body : row.comment.body;
            const org = isPost ? row.post.organization_name : row.comment.organization_name;
            const contentStatus = isPost ? row.post.status : row.comment.status;
            return (
              <li
                key={row.id}
                className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
              >
                <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                  <span className="rounded-full bg-muted px-2 py-0.5 font-semibold capitalize text-foreground">
                    {row.reason}
                  </span>
                  <span>{org}</span>
                  <span>reported by {row.reporter_email}</span>
                  <span className="ml-auto capitalize">content: {contentStatus}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-body-sm">{body}</p>
                {row.description ? (
                  <p className="text-caption italic text-muted-foreground">“{row.description}”</p>
                ) : null}
                {row.status === 'open' || contentStatus === 'hidden' ? (
                  <div className="flex flex-wrap gap-2">
                    {row.status === 'open' && contentStatus !== 'hidden' ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        loading={resolve.isPending}
                        onClick={() => resolve.mutate({ id: row.id, action: 'hide' })}
                      >
                        Hide content
                      </Button>
                    ) : null}
                    {row.status === 'open' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => resolve.mutate({ id: row.id, action: 'dismiss' })}
                      >
                        Dismiss report
                      </Button>
                    ) : null}
                    {contentStatus === 'hidden' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => resolve.mutate({ id: row.id, action: 'restore' })}
                      >
                        Restore
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
