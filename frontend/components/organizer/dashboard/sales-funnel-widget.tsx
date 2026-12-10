'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, Filter } from 'lucide-react';
import { ProgressBar } from '@/components/ui';
import { ErrorState, Panel, Skeleton, StatusPill } from '@/components/organizer/primitives';
import type { EventAnalytics, EventRow, LabelValue, OrganizerFunnelRow } from '@/lib/api/organizer';
import { computeSalesFunnel } from '@/lib/organizer/dashboard-metrics';
import { DashboardPermissionNotice } from './dashboard-primitives';

/**
 * Section D — Sales Funnel
 *
 * Customer booking journey stages:
 * 1. Event Views (`EventAnalytics.engagement.views` — per-event only; `null` globally or pre-beacon)
 * 2. Booking Started (`add_to_cart` / `bookings_started`)
 * 3. Payment Completed (`orders` / `bookings_paid`)
 * 4. Abandoned Bookings (`started - completed`)
 */
export function SalesFunnelWidget({
  selectedEvent,
  eventAnalytics,
  funnelRows,
  bookingsByStatus,
  loading,
  error,
  onRetry,
  canViewAnalytics,
}: {
  selectedEvent: EventRow | null;
  eventAnalytics: EventAnalytics | undefined;
  funnelRows: readonly OrganizerFunnelRow[];
  bookingsByStatus?: readonly LabelValue[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  canViewAnalytics: boolean;
}) {
  const funnel = React.useMemo(
    () =>
      computeSalesFunnel({
        selectedEvent,
        eventAnalytics: eventAnalytics ?? null,
        funnelRows,
        bookingsByStatus,
      }),
    [selectedEvent, eventAnalytics, funnelRows, bookingsByStatus],
  );

  const maxMeasured = Math.max(
    1,
    ...funnel.stages
      .filter((s) => s.id !== 'abandoned' && typeof s.count === 'number')
      .map((s) => s.count ?? 0),
  );

  return (
    <Panel
      title="Sales Funnel"
      subtitle={funnel.scopeLabel}
      actions={
        <Link
          href={
            selectedEvent
              ? `/dashboard/events/${selectedEvent.id}/analytics`
              : '/dashboard/analytics'
          }
          className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-primary underline-offset-4 hover:underline"
        >
          Details
          <ArrowRight className="size-3" aria-hidden />
        </Link>
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col justify-between gap-3.5 p-card">
        {selectedEvent && !canViewAnalytics ? (
          <DashboardPermissionNotice permission="Analytics" />
        ) : error ? (
          <ErrorState message="Could not load funnel data." onRetry={onRetry} />
        ) : loading ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-caption">
              <span className="inline-flex items-center gap-1 rounded-md bg-sunken px-2.5 py-1 text-foreground">
                <Filter className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                Checkout conversion:{' '}
                <strong className="tabular-nums">
                  {funnel.checkoutConversionPct === null
                    ? '—'
                    : `${funnel.checkoutConversionPct}%`}
                </strong>
              </span>
              {funnel.viewsTracked && funnel.overallConversionPct !== null ? (
                <span className="rounded-md bg-sunken px-2.5 py-1 text-foreground">
                  View-to-order:{' '}
                  <strong className="tabular-nums">{funnel.overallConversionPct}%</strong>
                </span>
              ) : null}
            </div>

            <ol className="flex flex-1 flex-col justify-between gap-2.5">
              {funnel.stages.map((stage, index) => {
                const isAbandoned = stage.id === 'abandoned';
                const ratio =
                  stage.count !== null && maxMeasured > 0
                    ? Math.min(1, stage.count / maxMeasured)
                    : 0;
                return (
                  <li
                    key={stage.id}
                    className="flex flex-col gap-1.5 rounded-lg border border-border bg-sunken/40 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <span className="min-w-0 text-body-sm font-medium text-foreground">
                        {index + 1}. {stage.label}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {stage.conversionPct !== null ? (
                          <StatusPill tone="success">{stage.conversionPct}% conv.</StatusPill>
                        ) : null}
                        {stage.dropOffPct !== null ? (
                          <StatusPill tone={isAbandoned ? 'warning' : 'neutral'}>
                            {stage.dropOffPct}% drop-off
                          </StatusPill>
                        ) : null}
                        <span className="min-w-[2.5rem] text-right text-body-sm font-semibold tabular-nums text-foreground">
                          {stage.count === null
                            ? 'Unavailable'
                            : stage.count.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>

                    {stage.count !== null ? (
                      <ProgressBar
                        value={ratio}
                        aria-label={`${stage.label}: ${stage.count}`}
                      />
                    ) : null}

                    {stage.note ? (
                      <p className="text-caption text-muted-foreground">{stage.note}</p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
    </Panel>
  );
}
