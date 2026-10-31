'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, MapPin, Music4, Users, Wallet } from 'lucide-react';
import { OCCASION_LABELS, PERFORMER_TYPE_LABELS, fetchEnquiry, withdrawEnquiry } from '@/lib/api/enquiries';
import { ApiError } from '@/lib/api/errors';
import { SceneNotFound } from '@/components/illustrations/scenes';
import { formatMoney } from '@/lib/discovery/format';
import { EnquiryStatusBadge, SuggestedBands, TeamMessage } from './enquiry-parts';

/**
 * One request and what the Curatix team has said about it.
 *
 * Hire a Band is admin-mediated: there are no quotes to compare or accept. The
 * team contacts the customer, suggests bands and, if a band was named,
 * speaks to it. This page shows the status, the team's message and the bands
 * proposed, and polls so a new message appears without a reload.
 */
export function RequestDetail({ requestId }: { requestId: string }) {
  const client = useQueryClient();
  const [error, setError] = React.useState<string | null>(null);

  const request = useQuery({
    queryKey: ['hire', 'enquiry', requestId],
    queryFn: () => fetchEnquiry(requestId),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const withdraw = useMutation({
    mutationFn: () => withdrawEnquiry(requestId),
    onSuccess: () => {
      setError(null);
      void client.invalidateQueries({ queryKey: ['hire'] });
    },
    onError: (thrown) =>
      setError(
        thrown instanceof ApiError ? thrown.message : 'Could not withdraw that request. Try again.',
      ),
  });

  if (request.isError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-strong bg-sunken px-4 py-10 text-center sm:px-6 sm:py-14"
      >
        <SceneNotFound className="h-24 sm:h-28" />
        <p className="text-body font-medium">We could not find that request</p>
        <p className="max-w-sm text-body-sm text-muted-foreground">
          It may have been withdrawn, or it may belong to another account.
        </p>
        <Link
          href="/hire/requests"
          className="inline-flex h-control items-center rounded-full border border-border bg-surface px-pill text-label transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          All your requests
        </Link>
      </div>
    );
  }

  if (request.isPending) {
    return <div className="skeleton h-64 w-full rounded-2xl" aria-hidden />;
  }

  const brief = request.data;
  const withdrawable = brief.status === 'new' || brief.status === 'in_progress';

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <header className="flex flex-col gap-3 sm:gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <EnquiryStatusBadge enquiry={brief} />
        </div>

        <h1 className="text-h3 sm:text-h2">
          {PERFORMER_TYPE_LABELS[brief.performer_type]} for a{' '}
          {(OCCASION_LABELS[brief.occasion] ?? brief.occasion).toLowerCase()}
        </h1>

        <dl className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
          <Fact icon={MapPin} label="City" value={brief.city} />
          <Fact
            icon={CalendarDays}
            label="Date"
            value={new Date(brief.event_date).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          />
          <Fact
            icon={Wallet}
            label="Budget"
            value={`${formatMoney(brief.budget_min_minor)} – ${formatMoney(brief.budget_max_minor)}`}
          />
          {brief.guests ? <Fact icon={Users} label="Guests" value={String(brief.guests)} /> : null}
          {brief.preferred_band ? (
            <Fact icon={Music4} label="Band you named" value={brief.preferred_band} />
          ) : null}
        </dl>

        {brief.notes ? (
          <p className="max-w-2xl whitespace-pre-line rounded-xl border border-border bg-surface p-4 text-body-sm text-muted-foreground">
            {brief.notes}
          </p>
        ) : null}
      </header>

      <TeamMessage message={brief.customer_message} />
      <SuggestedBands bands={brief.suggested_bands} />

      {brief.status === 'new' ? (
        <p className="max-w-2xl rounded-xl border border-dashed border-border-strong bg-sunken p-4 text-body-sm text-muted-foreground">
          The Curatix team has your request and will contact you on the phone or email you gave. This
          page updates when we write.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-body-sm text-muted-foreground">
          {error}
        </p>
      ) : null}

      {withdrawable ? (
        <div>
          <button
            type="button"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate()}
            className="inline-flex h-control items-center rounded-full border border-border px-pill text-label transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            {withdraw.isPending ? 'Withdrawing…' : 'Withdraw this request'}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof MapPin; label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-surface p-3 sm:p-4">
      <dt className="flex items-center gap-1.5 text-caption uppercase tracking-wide text-muted-foreground">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
      </dt>
      <dd className="truncate text-body-sm text-foreground">{value}</dd>
    </div>
  );
}
