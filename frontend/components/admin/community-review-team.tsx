'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  decideTeamMember,
  fetchReviewReports,
  fetchTeamQueue,
  resolveReviewReport,
} from '@/lib/api/community-showcase';
import { errorMessage } from '@/lib/api/errors';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';

const loading = (
  <div className="flex flex-col gap-3" aria-busy="true">
    <Skeleton className="h-24 w-full" />
    <Skeleton className="h-24 w-full" />
  </div>
);

/** Reported reviews. "Hide" goes through the reviews service, so the event's rating stays honest. */
export function ReviewReportList({ status }: { status: 'open' | 'actioned' | 'dismissed' }) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['admin-review-reports', status],
    queryFn: async () => (await fetchReviewReports(status)).data,
  });
  const resolve = useMutation({
    mutationFn: (v: { id: string; action: 'hide' | 'dismiss' }) =>
      resolveReviewReport(v.id, v.action),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['admin-review-reports'] }),
  });
  if (list.isPending) return loading;
  if (list.isError)
    return (
      <EmptyState
        title="Could not load reports"
        action={<Button onClick={() => list.refetch()}>Try again</Button>}
      />
    );
  if (list.data.length === 0)
    return <EmptyState title="Nothing here" description={`No ${status} review reports.`} />;
  return (
    <ul className="flex flex-col gap-3">
      {resolve.isError ? (
        <p role="alert" className="text-body-sm font-medium">
          {errorMessage(resolve.error)}
        </p>
      ) : null}
      {list.data.map((r) => (
        <li
          key={r.id}
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
            <span className="rounded-full bg-muted px-2 py-0.5 font-semibold capitalize text-foreground">
              {r.reason}
            </span>
            <span>
              {r.review.organization_name} · {r.review.event_title}
            </span>
            <span>reported by {r.reporter_email}</span>
            <span className="ml-auto capitalize">review: {r.review.status}</span>
          </div>
          <p className="text-body-sm">
            <span className="font-semibold">{r.review.rating}★</span>{' '}
            {r.review.body || <em>No text</em>}
          </p>
          {r.description ? (
            <p className="text-caption italic text-muted-foreground">“{r.description}”</p>
          ) : null}
          {r.status === 'open' ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="destructive"
                loading={resolve.isPending}
                onClick={() => resolve.mutate({ id: r.id, action: 'hide' })}
              >
                Hide review
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => resolve.mutate({ id: r.id, action: 'dismiss' })}
              >
                Dismiss report
              </Button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Team members waiting for approval before they appear on a public page. */
export function TeamApprovalList({ status }: { status: 'pending' | 'approved' | 'rejected' }) {
  const client = useQueryClient();
  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const list = useQuery({
    queryKey: ['admin-team-queue', status],
    queryFn: async () => (await fetchTeamQueue(status)).data,
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) =>
      decideTeamMember(v.id, v.approve, reasons[v.id] ?? ''),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['admin-team-queue'] }),
  });
  if (list.isPending) return loading;
  if (list.isError)
    return (
      <EmptyState
        title="Could not load the queue"
        action={<Button onClick={() => list.refetch()}>Try again</Button>}
      />
    );
  if (list.data.length === 0)
    return <EmptyState title="Nothing here" description={`No ${status} team members.`} />;
  return (
    <ul className="flex flex-col gap-3">
      {decide.isError ? (
        <p role="alert" className="text-body-sm font-medium">
          {errorMessage(decide.error)}
        </p>
      ) : null}
      {list.data.map((m) => (
        <li
          key={m.id}
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <div className="flex items-center gap-3">
            {m.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- storage host is configurable
              <img
                src={m.photo_url}
                alt={m.photo_alt}
                className="size-14 rounded-full object-cover"
              />
            ) : (
              <span className="flex size-14 items-center justify-center rounded-full bg-muted text-caption">
                No photo
              </span>
            )}
            <div>
              <p className="font-semibold">
                {m.name} <span className="font-normal text-muted-foreground">· {m.role}</span>
              </p>
              <p className="text-caption text-muted-foreground">{m.organization_name}</p>
            </div>
          </div>
          {m.bio ? <p className="text-body-sm">{m.bio}</p> : null}
          {m.status === 'pending' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                loading={decide.isPending}
                onClick={() => decide.mutate({ id: m.id, approve: true })}
              >
                Approve
              </Button>
              <input
                aria-label={`Reason for rejecting ${m.name}`}
                placeholder="Reason (required to reject)"
                value={reasons[m.id] ?? ''}
                maxLength={200}
                onChange={(e) => setReasons((r) => ({ ...r, [m.id]: e.target.value }))}
                className="min-w-48 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-body-sm"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!(reasons[m.id] ?? '').trim()}
                onClick={() => decide.mutate({ id: m.id, approve: false })}
              >
                Reject
              </Button>
            </div>
          ) : m.rejection_reason ? (
            <p className="text-caption text-muted-foreground">Rejected: {m.rejection_reason}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
