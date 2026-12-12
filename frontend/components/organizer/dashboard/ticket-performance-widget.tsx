'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, Users } from 'lucide-react';
import {
  ProgressBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import {
  EmptyState,
  ErrorState,
  Panel,
  Skeleton,
  StatusPill,
} from '@/components/organizer/primitives';
import { formatMoney } from '@/lib/discovery/format';
import type { EventRow, TierAnalytics } from '@/lib/api/organizer';
import type { TicketTier } from '@/lib/api/types';
import { summarizeTicketCategories } from '@/lib/organizer/dashboard-metrics';
import { useEventAnalytics, useOwnerEventTiers } from '@/lib/organizer/queries';

/**
 * Section E — Ticket Type Performance
 *
 * Equal-height Panel layout with aligned tier rows, safe truncation for long
 * tier names, clean wrapping at 320px+, and explicit Group Pass breakdown
 * (group bookings sold vs individual attendees covered).
 */
export function TicketPerformanceWidget({
  events,
  selectedEvent,
  selectedEventAnalytics,
  selectedEventTiers,
  canViewFinance,
  canViewAnalytics,
}: {
  events: readonly EventRow[];
  selectedEvent: EventRow | null;
  selectedEventAnalytics: TierAnalytics[] | undefined;
  selectedEventTiers: TicketTier[] | undefined;
  canViewFinance: boolean;
  canViewAnalytics: boolean;
}) {
  const defaultFallbackId = React.useMemo(() => {
    const withStock = events.find((e) => e.status === 'live' && e.capacity > 0);
    return withStock?.id ?? events[0]?.id ?? '';
  }, [events]);

  const [fallbackEventId, setFallbackEventId] = React.useState<string>('');
  const activeEventId = selectedEvent?.id || fallbackEventId || defaultFallbackId;
  const usingFallback = !selectedEvent && Boolean(activeEventId);

  const fallbackAnalytics = useEventAnalytics(
    usingFallback && canViewAnalytics ? activeEventId : null,
    30,
  );
  const fallbackTiers = useOwnerEventTiers(usingFallback ? activeEventId : null);

  const fallbackTierRows = fallbackTiers.data;
  const fallbackTierStats = fallbackAnalytics.data?.tiers;
  const rawTiers = React.useMemo(
    () => (selectedEvent ? (selectedEventTiers ?? []) : (fallbackTierRows ?? [])),
    [selectedEvent, selectedEventTiers, fallbackTierRows],
  );
  const tierStats = React.useMemo(
    () => (selectedEvent ? (selectedEventAnalytics ?? []) : (fallbackTierStats ?? [])),
    [selectedEvent, selectedEventAnalytics, fallbackTierStats],
  );

  const financeHidden =
    !canViewFinance || (usingFallback ? Boolean(fallbackAnalytics.data?.finance_hidden) : false);

  const rows = React.useMemo(
    () =>
      summarizeTicketCategories({
        rawTiers,
        tierAnalytics: tierStats,
        canViewFinance: !financeHidden,
      }),
    [rawTiers, tierStats, financeHidden],
  );

  const isLoading = selectedEvent
    ? !selectedEventTiers && !selectedEventAnalytics
    : usingFallback && fallbackTiers.isPending;

  const isError = usingFallback && fallbackTiers.isError;
  const resolvedEvent = selectedEvent ?? events.find((e) => e.id === activeEventId) ?? null;

  return (
    <Panel
      title="Ticket Type Performance"
      subtitle={
        resolvedEvent
          ? `${resolvedEvent.title} · per-category sales & remaining capacity`
          : 'Select or create an event to see tier breakdown'
      }
      actions={
        resolvedEvent ? (
          <Link
            href={`/dashboard/events/${resolvedEvent.id}/edit`}
            className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-primary underline-offset-4 hover:underline"
          >
            Edit tiers
            <ArrowRight className="size-3" aria-hidden />
          </Link>
        ) : null
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col gap-3 p-card">
        {!selectedEvent && events.length > 0 ? (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-caption text-muted-foreground">
              Ticket categories are per event:
            </span>
            <div className="w-full min-w-0 sm:w-56">
              <Select value={activeEventId} onValueChange={setFallbackEventId}>
                <SelectTrigger
                  className="h-9 w-full min-w-0 overflow-hidden [&>span]:truncate"
                  aria-label="Choose event for ticket breakdown"
                >
                  <SelectValue placeholder="Choose event" />
                </SelectTrigger>
                <SelectContent>
                  {events.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : null}

        {isError ? (
          <ErrorState
            message="Could not load ticket category breakdown."
            onRetry={() => {
              void fallbackTiers.refetch();
              if (canViewAnalytics) void fallbackAnalytics.refetch();
            }}
          />
        ) : isLoading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-border bg-sunken/30">
            <EmptyState
              title="No ticket types yet"
              body="Add Early Bird, General Admission, VIP, Group Pass, Free Entry, or Custom tiers in the event wizard."
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-col gap-2 rounded-lg border border-border bg-sunken/40 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-body-sm font-semibold text-foreground">
                        {row.name}
                      </span>
                      <StatusPill tone={row.isGroupPass ? 'info' : 'neutral'}>
                        {row.kindLabel}
                      </StatusPill>
                      {row.isPast && !row.isDeleted ? (
                        <StatusPill tone="warning">Closed</StatusPill>
                      ) : null}
                      {row.isDeleted ? <StatusPill tone="danger">Removed</StatusPill> : null}
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-body-sm font-semibold tabular-nums text-foreground">
                      {row.revenueMinor === null
                        ? financeHidden
                          ? 'Restricted'
                          : '—'
                        : row.isFreeEntry
                          ? '₹0 (Free)'
                          : formatMoney(row.revenueMinor)}
                    </p>
                    <p className="text-caption tabular-nums text-muted-foreground">
                      {row.pctSold === null ? '—' : `${row.pctSold}% sold`}
                    </p>
                  </div>
                </div>

                {row.pctSold !== null ? (
                  <ProgressBar
                    value={Math.min(1, row.pctSold / 100)}
                    aria-label={`${row.name}: ${row.pctSold}% sold`}
                  />
                ) : null}

                {row.isGroupPass ? (
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-caption text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 text-foreground">
                      <Users className="size-3.5 shrink-0 text-primary" aria-hidden />
                      <span className="tabular-nums">
                        <strong>{row.soldUnits}</strong> group booking
                        {row.soldUnits === 1 ? '' : 's'} sold ·{' '}
                        <strong>{row.attendeesCovered}</strong> attendee
                        {row.attendeesCovered === 1 ? '' : 's'} covered
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {row.remainingUnits} bookings ({row.remainingAttendees} seats) left
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-muted-foreground">
                    <span className="tabular-nums">
                      {row.soldUnits.toLocaleString('en-IN')} /{' '}
                      {row.totalAllocationUnits.toLocaleString('en-IN')} sold
                    </span>
                    <span className="tabular-nums">
                      {row.remainingUnits.toLocaleString('en-IN')} remaining
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
