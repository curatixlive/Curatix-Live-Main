'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, BarChart3 } from 'lucide-react';
import { ProgressBar } from '@/components/ui';
import { EmptyState, ErrorState, Panel, Poster, Skeleton } from '@/components/organizer/primitives';
import { StatusBadge } from '@/components/organizer/status-badge';
import { formatMoney } from '@/lib/discovery/format';
import type { EventRow, OrganizerFunnelRow } from '@/lib/api/organizer';

/**
 * Section G — Event Performance Comparison
 *
 * Compact cross-event comparison table (desktop/tablet landscape) and equal-height
 * stacked cards (mobile), displaying poster thumbnail, title, status, sold/capacity
 * utilisation bar, revenue (finance-gated), booking conversion, and Analytics link.
 */
export function EventPerformanceWidget({
  events,
  funnelRows,
  selectedEventId,
  loading,
  error,
  onRetry,
  canViewFinance,
}: {
  events: readonly EventRow[];
  funnelRows: readonly OrganizerFunnelRow[];
  selectedEventId: string;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  canViewFinance: boolean;
}) {
  const funnelById = React.useMemo(
    () => new Map(funnelRows.map((row) => [row.id, row])),
    [funnelRows],
  );

  const visibleEvents = React.useMemo(() => {
    const base = selectedEventId ? events.filter((e) => e.id === selectedEventId) : events.slice();
    if (!selectedEventId) {
      base.sort((a, b) => b.revenue_minor - a.revenue_minor || b.sold - a.sold);
    }
    return base.slice(0, 6);
  }, [events, selectedEventId]);

  return (
    <Panel
      title="Event Performance"
      subtitle={
        selectedEventId
          ? 'Selected event performance summary'
          : 'Top events compared by sales, capacity fill, revenue and checkout conversion'
      }
      actions={
        <Link
          href="/dashboard/analytics"
          className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-primary underline-offset-4 hover:underline"
        >
          Full funnel
          <ArrowRight className="size-3" aria-hidden />
        </Link>
      }
      className="h-full"
    >
      {error ? (
        <ErrorState message="Could not load event performance." onRetry={onRetry} />
      ) : loading ? (
        <div className="space-y-3 p-card">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : visibleEvents.length === 0 ? (
        <div className="p-card">
          <EmptyState
            icon={BarChart3}
            title="No events to compare"
            body="Create and publish an event to compare sales velocity, revenue and conversion across shows."
          />
        </div>
      ) : (
        <>
          {/* Mobile & portrait tablet stacked cards */}
          <ul className="grid grid-cols-1 gap-3 p-card sm:grid-cols-2 lg:hidden">
            {visibleEvents.map((event) => {
              const funnel = funnelById.get(event.id);
              const fillRatio =
                event.capacity > 0 ? Math.min(1, event.sold / event.capacity) : null;
              const fillPct = fillRatio !== null ? Math.round(fillRatio * 100) : null;
              return (
                <li
                  key={event.id}
                  className="flex h-full min-w-0 flex-col justify-between gap-2.5 rounded-lg border border-border bg-sunken/40 p-3"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="size-10 shrink-0 overflow-hidden rounded-md bg-muted">
                      <Poster url={event.poster_url} className="size-full object-cover" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/dashboard/events/${event.id}/analytics`}
                          className="line-clamp-2 min-w-0 flex-1 text-body-sm font-semibold text-foreground hover:underline"
                        >
                          {event.title}
                        </Link>
                        <StatusBadge status={event.status} />
                      </div>
                      <p className="truncate text-caption text-muted-foreground">
                        {event.city || event.venue}
                      </p>
                    </div>
                  </div>

                  {fillRatio !== null ? (
                    <div className="space-y-1">
                      <div className="flex justify-between text-caption tabular-nums">
                        <span className="text-muted-foreground">
                          {event.sold.toLocaleString('en-IN')} /{' '}
                          {event.capacity.toLocaleString('en-IN')} tickets
                        </span>
                        <span className="font-medium text-foreground">{fillPct}%</span>
                      </div>
                      <ProgressBar
                        value={fillRatio}
                        aria-label={`${event.title} fill ${fillPct}%`}
                      />
                    </div>
                  ) : (
                    <p className="text-caption text-muted-foreground">
                      No ticket inventory configured
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-caption">
                    <span className="tabular-nums text-foreground">
                      Revenue:{' '}
                      <strong>
                        {canViewFinance ? formatMoney(event.revenue_minor) : 'Restricted'}
                      </strong>
                    </span>
                    <Link
                      href={`/dashboard/events/${event.id}/analytics`}
                      className="font-medium text-primary hover:underline"
                    >
                      {funnel && funnel.conversion_pct !== null
                        ? `${funnel.bookings_paid}/${funnel.bookings_started} (${funnel.conversion_pct}%)`
                        : 'Analytics →'}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Desktop & landscape tablet comparison table */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-left text-body-sm">
              <thead>
                <tr className="border-b border-border bg-sunken/50 text-caption font-medium text-muted-foreground">
                  <th className="px-card py-2.5">Event</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Tickets Sold</th>
                  <th className="px-3 py-2.5">Capacity Fill</th>
                  <th className="px-3 py-2.5">Revenue</th>
                  <th className="px-3 py-2.5">Booking Perf.</th>
                  <th className="px-card py-2.5 text-right">Analytics</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleEvents.map((event) => {
                  const funnel = funnelById.get(event.id);
                  const fillRatio =
                    event.capacity > 0 ? Math.min(1, event.sold / event.capacity) : null;
                  const fillPct = fillRatio !== null ? Math.round(fillRatio * 100) : null;
                  return (
                    <tr key={event.id} className="hover:bg-sunken/40">
                      <td className="max-w-[17rem] px-card py-3">
                        <div className="flex items-center gap-2.5">
                          <span className="size-8 shrink-0 overflow-hidden rounded bg-muted">
                            <Poster url={event.poster_url} className="size-full object-cover" />
                          </span>
                          <div className="min-w-0">
                            <Link
                              href={`/dashboard/events/${event.id}/analytics`}
                              className="block truncate font-medium text-foreground hover:underline"
                            >
                              {event.title}
                            </Link>
                            <span className="block truncate text-caption text-muted-foreground">
                              {event.venue}
                              {event.city ? `, ${event.city}` : ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge status={event.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums text-foreground">
                        {event.sold.toLocaleString('en-IN')}{' '}
                        <span className="text-muted-foreground">
                          / {event.capacity.toLocaleString('en-IN')}
                        </span>
                      </td>
                      <td className="min-w-[9rem] px-3 py-3">
                        {fillRatio !== null ? (
                          <div className="flex items-center gap-2">
                            <ProgressBar
                              value={fillRatio}
                              className="flex-1"
                              aria-label={`${event.title} ${fillPct}% filled`}
                            />
                            <span className="w-10 text-right text-caption font-medium tabular-nums">
                              {fillPct}%
                            </span>
                          </div>
                        ) : (
                          <span className="text-caption text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-medium tabular-nums text-foreground">
                        {canViewFinance ? formatMoney(event.revenue_minor) : 'Restricted'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-caption tabular-nums text-muted-foreground">
                        {funnel ? (
                          <span>
                            <strong className="text-foreground">{funnel.bookings_paid}</strong> /{' '}
                            {funnel.bookings_started}{' '}
                            {funnel.conversion_pct !== null ? `(${funnel.conversion_pct}%)` : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-card py-3 text-right">
                        <Link
                          href={`/dashboard/events/${event.id}/analytics`}
                          className="inline-flex items-center gap-1 text-caption font-medium text-primary hover:underline"
                        >
                          Inspect
                          <ArrowRight className="size-3" aria-hidden />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}
