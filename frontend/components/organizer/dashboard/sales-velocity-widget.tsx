'use client';

import * as React from 'react';
import { Flame, Gauge, PackageCheck, Timer } from 'lucide-react';
import { ProgressBar } from '@/components/ui';
import { ErrorState, Panel, Skeleton, StatusPill } from '@/components/organizer/primitives';
import type { EventAnalytics, EventRow, OrganizerOverview, SeriesPoint } from '@/lib/api/organizer';
import { computeSalesVelocity, istToday } from '@/lib/organizer/dashboard-metrics';
import { useTimeseries } from '@/lib/organizer/queries';
import { DashboardMetricTile, DashboardPermissionNotice } from './dashboard-primitives';

function formatIsoDate(iso: string): string {
  const parsed = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Section F — Ticket Sales Velocity
 *
 * Uses shared `DashboardMetricTile` cells for identical sizing and stretches
 * cleanly inside paired desktop grid rows (`h-full flex-1 justify-between`).
 */
export function SalesVelocityWidget({
  overview,
  events,
  selectedEvent,
  eventAnalytics,
  loading,
  error,
  onRetry,
  canViewAnalytics,
}: {
  overview: OrganizerOverview | undefined;
  events: readonly EventRow[];
  selectedEvent: EventRow | null;
  eventAnalytics: EventAnalytics | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  canViewAnalytics: boolean;
}) {
  const ticketSeries14 = useTimeseries('tickets', 14);
  const todayIso = istToday();

  const velocity = React.useMemo(() => {
    if (selectedEvent && eventAnalytics) {
      const dailyPoints: SeriesPoint[] = eventAnalytics.booking_window.map((d) => ({
        date: d.date,
        value: d.seats,
      }));
      const todayEntry = dailyPoints.find((d) => d.date === todayIso);
      return computeSalesVelocity({
        ticketsSoldToday: todayEntry?.value ?? 0,
        dailyPoints,
        sold: eventAnalytics.sold,
        capacity: eventAnalytics.capacity,
        eventStartsAt: selectedEvent.starts_at,
        todayIso,
      });
    }

    const activeRows = events.filter((e) => e.status === 'live' && e.capacity > 0);
    const totalSold = activeRows.reduce((s, r) => s + r.sold, 0);
    const totalCapacity = activeRows.reduce((s, r) => s + r.capacity, 0);

    return computeSalesVelocity({
      ticketsSoldToday: overview?.tickets_sold_today ?? 0,
      dailyPoints: ticketSeries14.data?.points ?? [],
      sold: totalSold,
      capacity: totalCapacity,
      eventStartsAt: null,
      todayIso,
    });
  }, [selectedEvent, eventAnalytics, events, overview, ticketSeries14.data, todayIso]);

  const isPending = loading || (!selectedEvent && ticketSeries14.isPending);
  const isError = error || (!selectedEvent && ticketSeries14.isError);

  return (
    <Panel
      title="Ticket Sales Velocity"
      subtitle={
        selectedEvent
          ? `${selectedEvent.title} · trailing 14-day pace`
          : 'Published events · trailing 14-day run rate'
      }
      actions={
        velocity.estimatedSellOutDate ? (
          <StatusPill tone={velocity.afterEventStart ? 'warning' : 'info'}>Estimate</StatusPill>
        ) : null
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col justify-between gap-4 p-card">
        {selectedEvent && !canViewAnalytics ? (
          <DashboardPermissionNotice permission="Analytics" />
        ) : isError ? (
          <ErrorState
            message="Could not calculate ticket sales velocity."
            onRetry={() => {
              onRetry();
              if (!selectedEvent) void ticketSeries14.refetch();
            }}
          />
        ) : isPending ? (
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
              <DashboardMetricTile
                icon={<Flame className="size-3.5" aria-hidden />}
                label="Sold today"
                value={velocity.ticketsSoldToday.toLocaleString('en-IN')}
                subtext="Tickets issued today"
              />
              <DashboardMetricTile
                icon={<Gauge className="size-3.5" aria-hidden />}
                label="Avg daily sales"
                value={`${velocity.avgDailySales.toLocaleString('en-IN')} / day`}
                subtext={`${velocity.activeDaysCount} active day(s)`}
              />
              <DashboardMetricTile
                icon={<PackageCheck className="size-3.5" aria-hidden />}
                label="Remaining stock"
                value={velocity.remainingInventory.toLocaleString('en-IN')}
                subtext="Available capacity"
              />
              <DashboardMetricTile
                icon={<Timer className="size-3.5" aria-hidden />}
                label="Est. sell-out"
                value={
                  velocity.estimatedSellOutDate
                    ? formatIsoDate(velocity.estimatedSellOutDate)
                    : 'Not enough data'
                }
                subtext={
                  velocity.estimatedDaysToSellOut
                    ? `~${velocity.estimatedDaysToSellOut} day(s) at pace`
                    : 'Requires >= 2 active days'
                }
              />
            </dl>

            <div className="flex flex-col gap-2">
              {velocity.pctCapacitySold !== null ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-caption">
                    <span className="text-muted-foreground">Capacity sold</span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {velocity.pctCapacitySold}% ({velocity.totalSold.toLocaleString('en-IN')} /{' '}
                      {velocity.totalCapacity.toLocaleString('en-IN')})
                    </span>
                  </div>
                  <ProgressBar
                    value={Math.min(1, velocity.pctCapacitySold / 100)}
                    aria-label={`${velocity.pctCapacitySold}% of capacity sold`}
                  />
                </div>
              ) : null}

              <p className="text-caption text-muted-foreground">
                {velocity.insufficientHistoryReason
                  ? velocity.insufficientHistoryReason
                  : `Estimate only — not a guarantee.${
                      velocity.afterEventStart
                        ? ' Current pace projects sell-out after event start.'
                        : ''
                    }`}
              </p>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
