'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Clock,
  Receipt,
  Users,
} from 'lucide-react';
import { EmptyState, ErrorState, Panel, Skeleton, StatusPill } from '@/components/organizer/primitives';
import { StatusBadge } from '@/components/organizer/status-badge';
import { formatMoney } from '@/lib/discovery/format';
import type { EventRow } from '@/lib/api/organizer';
import type { RefundRequest } from '@/lib/api/refund-requests';
import { useAttention } from '@/lib/organizer/attention';

function countdownText(startsAt: string): string {
  const days = Math.ceil((Date.parse(startsAt) - Date.now()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days}d`;
}

/**
 * Section I — Event Operations
 *
 * Centralises upcoming schedule, operational attention alerts, pending refund
 * requests, zero-sale live events, and waitlist demand inside an equal-height
 * `Panel` container with consistent responsive counter tiles and action rows.
 */
export function EventOperationsWidget({
  events,
  selectedEventId,
  pendingRefundRequests,
  loading,
  error,
  onRetry,
  canViewFinance,
}: {
  events: readonly EventRow[];
  selectedEventId: string;
  pendingRefundRequests: readonly RefundRequest[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  canViewFinance: boolean;
}) {
  const attention = useAttention();
  const nowMs = Date.now();

  const scopedEvents = React.useMemo(
    () => (selectedEventId ? events.filter((e) => e.id === selectedEventId) : events),
    [events, selectedEventId],
  );

  const upcomingEvents = React.useMemo(
    () =>
      scopedEvents
        .filter((e) => e.status === 'live' && Date.parse(e.starts_at) >= nowMs)
        .slice()
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
        .slice(0, 3),
    [scopedEvents, nowMs],
  );

  const zeroSaleLive = React.useMemo(
    () =>
      scopedEvents.filter(
        (e) =>
          e.status === 'live' &&
          Date.parse(e.starts_at) >= nowMs &&
          e.capacity > 0 &&
          e.sold === 0,
      ),
    [scopedEvents, nowMs],
  );

  const attentionItems = React.useMemo(() => {
    const items = attention.items;
    if (!selectedEventId) return items.slice(0, 2);
    return items.filter((item) => item.href.includes(selectedEventId)).slice(0, 2);
  }, [attention.items, selectedEventId]);

  const scopedRefunds = React.useMemo(
    () =>
      selectedEventId
        ? pendingRefundRequests.filter((r) => r.event_id === selectedEventId)
        : pendingRefundRequests,
    [pendingRefundRequests, selectedEventId],
  );

  const totalWaitlist = scopedEvents.reduce((sum, e) => sum + (e.waitlist ?? 0), 0);

  return (
    <Panel
      title="Event Operations"
      subtitle="Upcoming schedule, waitlist demand, pending refunds & blockers"
      actions={
        <Link
          href="/dashboard/events"
          className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-primary underline-offset-4 hover:underline"
        >
          All events
          <ArrowRight className="size-3" aria-hidden />
        </Link>
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col justify-between gap-4 p-card">
        {error ? (
          <ErrorState message="Could not load event operations." onRetry={onRetry} />
        ) : loading ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : (
          <>
            {/* Quick Operational Counters */}
            <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-3">
              <Link
                href="/dashboard/refunds"
                className="flex h-full min-w-0 flex-col justify-between rounded-lg border border-border bg-sunken/40 p-3 transition-colors hover:bg-muted"
              >
                <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
                  <Receipt className="size-3.5 shrink-0 text-primary" aria-hidden />
                  <span className="truncate">Refunds</span>
                </span>
                <p className="mt-1 truncate text-h4 tabular-nums text-foreground">
                  {scopedRefunds.length}{' '}
                  <span className="text-caption font-normal text-muted-foreground">pending</span>
                </p>
              </Link>

              <Link
                href="/dashboard/events?status=live"
                className="flex h-full min-w-0 flex-col justify-between rounded-lg border border-border bg-sunken/40 p-3 transition-colors hover:bg-muted"
              >
                <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
                  <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden />
                  <span className="truncate">Zero sales</span>
                </span>
                <p className="mt-1 truncate text-h4 tabular-nums text-foreground">
                  {zeroSaleLive.length}{' '}
                  <span className="text-caption font-normal text-muted-foreground">live</span>
                </p>
              </Link>

              <div className="flex h-full min-w-0 flex-col justify-between rounded-lg border border-border bg-sunken/40 p-3">
                <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
                  <Users className="size-3.5 shrink-0 text-primary" aria-hidden />
                  <span className="truncate">Waitlist</span>
                </span>
                <p className="mt-1 truncate text-h4 tabular-nums text-foreground">
                  {totalWaitlist}{' '}
                  <span className="text-caption font-normal text-muted-foreground">waiting</span>
                </p>
              </div>
            </div>

            {/* Events Requiring Attention + Pending Refunds */}
            {attentionItems.length > 0 || scopedRefunds.length > 0 ? (
              <div className="flex flex-col gap-2">
                <h3 className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                  Requires action
                </h3>
                <ul className="flex flex-col gap-2">
                  {scopedRefunds.slice(0, 2).map((req) => (
                    <li
                      key={req.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-sunken/40 px-3 py-2.5 text-body-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground">
                          Refund request · {req.event_title}
                        </p>
                        <p className="truncate text-caption text-muted-foreground">
                          {req.requested_by_name || req.requested_by_email}
                          {canViewFinance ? ` · ${formatMoney(req.booking_total_minor)}` : ''}
                        </p>
                      </div>
                      <Link
                        href="/dashboard/refunds"
                        className="shrink-0 text-caption font-medium text-primary hover:underline"
                      >
                        Decide
                      </Link>
                    </li>
                  ))}
                  {attentionItems.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-sunken/40 px-3 py-2.5 text-body-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground">{item.title}</p>
                        <p className="truncate text-caption text-muted-foreground">{item.detail}</p>
                      </div>
                      <Link
                        href={item.href}
                        className="shrink-0 text-caption font-medium text-primary hover:underline"
                      >
                        {item.action}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Upcoming Schedule */}
            <div className="flex flex-col gap-2">
              <h3 className="flex items-center gap-1.5 text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                <CalendarClock className="size-3.5" aria-hidden />
                Upcoming schedule
              </h3>
              {upcomingEvents.length === 0 ? (
                <div className="rounded-lg border border-border bg-sunken/30">
                  <EmptyState
                    title="No upcoming published events"
                    body="Publish an event to track its upcoming schedule and live sales."
                  />
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {upcomingEvents.map((event) => {
                    const starts = new Date(event.starts_at);
                    const waitlistCount = event.waitlist ?? 0;
                    return (
                      <li
                        key={event.id}
                        className="flex flex-col gap-2 rounded-lg border border-border bg-sunken/30 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill tone="info">{countdownText(event.starts_at)}</StatusPill>
                            <Link
                              href={`/dashboard/events?event=${event.id}`}
                              className="truncate text-body-sm font-medium text-foreground hover:underline"
                            >
                              {event.title}
                            </Link>
                            <StatusBadge status={event.status} />
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="size-3 shrink-0" aria-hidden />
                              {starts.toLocaleString('en-IN', {
                                weekday: 'short',
                                day: 'numeric',
                                month: 'short',
                                hour: 'numeric',
                                minute: '2-digit',
                              })}
                            </span>
                            <span>
                              · {event.sold}/{event.capacity} sold
                            </span>
                            {waitlistCount > 0 ? (
                              <Link
                                href={`/dashboard/events/${event.id}/follow-ups`}
                                className="font-medium text-primary hover:underline"
                              >
                                · {waitlistCount} waitlisted
                              </Link>
                            ) : null}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-3 text-caption font-medium">
                          <Link
                            href={`/dashboard/check-in?event=${event.id}`}
                            className="text-foreground hover:underline"
                          >
                            Scan
                          </Link>
                          <Link
                            href={`/dashboard/events/${event.id}/attendees`}
                            className="text-primary hover:underline"
                          >
                            Attendees
                          </Link>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
