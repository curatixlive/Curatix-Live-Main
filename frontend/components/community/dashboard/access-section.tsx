'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchManagers,
  grantManager,
  revokeManager,
  type CommunityManagerRow,
} from '@/lib/api/community-dashboard';
import { errorMessage } from '@/lib/api/errors';
import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState, ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';
import { ConfirmDialog } from './confirm-dialog';

/** Who else may run the community page. Owner (and platform staff) only. */
export function AccessSection() {
  const org = useCommunityOrg();
  const client = useQueryClient();
  const [email, setEmail] = React.useState('');
  const [toRevoke, setToRevoke] = React.useState<CommunityManagerRow | null>(null);
  const list = useQuery({
    queryKey: ['community', 'managers', org.id],
    queryFn: async () => (await fetchManagers(org.id)).data,
    enabled: org.isOwner,
  });
  const refresh = () =>
    void client.invalidateQueries({ queryKey: ['community', 'managers', org.id] });
  const grant = useMutation({
    mutationFn: () => grantManager(org.id, email.trim()),
    onSuccess: () => {
      setEmail('');
      refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeManager(id),
    onSuccess: () => {
      setToRevoke(null);
      refresh();
    },
  });

  if (!org.isOwner)
    return (
      <EmptyState
        title="Only the owner can change access"
        body="Community managers cannot add or remove other managers."
      />
    );

  return (
    <div className="flex flex-col gap-stack">
      <Panel
        title="Community managers"
        subtitle="A manager can post, add videos and team members, reply to reviews and feature events on this page. They cannot see payments, payouts, refunds or bookings, edit the organisation, or change this list."
      >
        <form
          className="flex flex-wrap items-end gap-3 p-card"
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) grant.mutate();
          }}
        >
          <div className="flex min-w-60 flex-1 flex-col gap-1">
            <Label htmlFor="mgr-email">Their Curatix account email</Label>
            <Input
              id="mgr-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Button type="submit" loading={grant.isPending} disabled={!email.trim()}>
            Give access
          </Button>
          {grant.isError ? (
            <p role="alert" className="basis-full text-body-sm font-medium">
              {errorMessage(grant.error)}
            </p>
          ) : null}
        </form>
      </Panel>
      <Panel title="Who has access">
        {list.isPending ? (
          <Skeleton className="m-card h-24" />
        ) : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState
            title="Only you, for now"
            body="Everything you grant is listed here and can be taken back."
          />
        ) : (
          <ul className="divide-y divide-border">
            {list.data.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 p-card">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-semibold">{m.name || m.email}</p>
                  <p className="truncate text-caption text-muted-foreground">
                    {m.email} · added by {m.granted_by} on{' '}
                    {new Date(m.granted_at).toLocaleDateString('en-IN')}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setToRevoke(m)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <ConfirmDialog
        open={toRevoke !== null}
        onOpenChange={(o) => !o && setToRevoke(null)}
        title={`Remove ${toRevoke?.name || toRevoke?.email || 'this manager'}'s access?`}
        description="They lose access immediately. What they already posted stays, credited to them."
        confirmLabel="Revoke access"
        pending={revoke.isPending}
        onConfirm={() => toRevoke && revoke.mutate(toRevoke.id)}
      />
    </div>
  );
}
