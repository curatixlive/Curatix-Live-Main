'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, QrCode, ShieldAlert, UserX } from 'lucide-react';
import { ProgressBar } from '@/components/ui';
import { ErrorState, Panel, Skeleton, StatusPill } from '@/components/organizer/primitives';
import type { EventAnalytics, EventRow, OrganizerOverview } from '@/lib/api/organizer';
import { DashboardMetricTile } from './dashboard-primitives';

const DENIAL_LABELS: Record<string, string> = {
  denied_already_used: 'Already checked in',
  denied_invalid: 'Invalid signature / QR',
  denied_wrong_event: 'Wrong event',
  denied_not_active: 'Refunded / voided',
  denied_out_of_window: 'Outside check-in window',
};

/**
 * Section J — Attendance & Check-in
 *
 * Equal-height `Panel` with shared `DashboardMetricTile` cells so no-shows,
 * attendance %, and refused scan details never stretch unevenly across rows.
 */
export function AttendanceCheckinWidget({
  overview,
  events,
  selectedEvent,
  eventAnalytics,
  loading,
  error,
  onRetry,
}: {
  overview: OrganizerOverview | undefined;
  events: readonly EventRow[];
  selectedEvent: EventRow | null;
  eventAnalytics: EventAnalytics | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  const isSingle = Boolean(selectedEvent && eventAnalytics);

  const ticketsSold = isSingle
    ? (eventAnalytics?.sold ?? 0)
    : events.reduce((sum, e) => sum + e.sold, 0);
  const checkedIn = isSingle
    ? (eventAnalytics?.checkins ?? 0)
    : events.reduce((sum, e) => sum + e.checkins, 0);

  const attendancePct = isSingle
    ? (eventAnalytics?.attendance_pct ?? null)
    : ticketsSold > 0
      ? Math.round((checkedIn / ticketsSold) * 1000) / 10
      : null;

  const globalNoShows = React.useMemo(() => {
    const finished = events.filter((e) => e.status === 'finished' && e.sold > 0);
    if (finished.length === 0) return null;
    return finished.reduce((sum, e) => sum + Math.max(0, e.sold - e.checkins), 0);
  }, [events]);

  const noShows = isSingle ? (eventAnalytics?.no_shows ?? null) : globalNoShows;

  const refusedBreakdown = React.useMemo(() => {
    if (!isSingle || !eventAnalytics?.scans_by_result) return [];
    return eventAnalytics.scans_by_result.filter((s) => s.label !== 'allowed' && s.value > 0);
  }, [isSingle, eventAnalytics]);

  const refusedTotal = refusedBreakdown.reduce((sum, item) => sum + item.value, 0);

  return (
    <Panel
      title="Attendance & Check-in"
      subtitle={
        isSingle
          ? `${selectedEvent?.title} · attendee-level gate status`
          : 'Ticket admissions across loaded events'
      }
      actions={
        <Link
          href={
            selectedEvent
              ? `/dashboard/check-in?event=${selectedEvent.id}`
              : '/dashboard/check-in'
          }
          className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-primary underline-offset-4 hover:underline"
        >
          Scan desk
          <ArrowRight className="size-3" aria-hidden />
        </Link>
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col justify-between gap-4 p-card">
        {error ? (
          <ErrorState message="Could not load attendance metrics." onRetry={onRetry} />
        ) : loading ? (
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
                icon={<QrCode className="size-3.5" aria-hidden />}
                label="Tickets sold"
                value={ticketsSold.toLocaleString('en-IN')}
                subtext="Valid attendee passes"
              />

              <DashboardMetricTile
                icon={<CheckCircle2 className="size-3.5 text-success-subtle-foreground" aria-hidden />}
                label="Checked in"
                value={checkedIn.toLocaleString('en-IN')}
                subtext={
                  !isSingle && overview ? `${overview.checkins_today} scanned today` : 'Admitted'
                }
              />

              <DashboardMetricTile
                label="Attendance %"
                value={attendancePct === null ? '—' : `${attendancePct}%`}
                subtext="Checked in vs sold"
              />

              <DashboardMetricTile
                icon={<UserX className="size-3.5 text-muted-foreground" aria-hidden />}
                label="No-shows"
                value={noShows === null ? '—' : noShows.toLocaleString('en-IN')}
                subtext={noShows === null ? 'Counted after event ends' : 'Ended events'}
              />
            </dl>

            <div className="flex flex-col gap-3">
              {attendancePct !== null ? (
                <ProgressBar
                  value={Math.min(1, attendancePct / 100)}
                  aria-label={`Attendance rate ${attendancePct}%`}
                />
              ) : null}

              <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-sunken/40 p-3 text-caption">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <ShieldAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
                    Refused gate scans
                  </span>
                  {isSingle ? (
                    <StatusPill tone={refusedTotal > 0 ? 'warning' : 'neutral'}>
                      {refusedTotal} refused
                    </StatusPill>
                  ) : (
                    <span className="text-muted-foreground">Select an event</span>
                  )}
                </div>
                {refusedBreakdown.length > 0 ? (
                  <ul className="mt-1 flex flex-wrap gap-2 text-muted-foreground">
                    {refusedBreakdown.map((item) => (
                      <li key={item.label}>
                        {DENIAL_LABELS[item.label] ?? item.label}:{' '}
                        <strong className="tabular-nums text-foreground">{item.value}</strong>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-muted-foreground">
                <span>
                  Attendee-level ticket scans (Group Pass scans per person). Session-level
                  attendance is unavailable in current backend APIs.
                </span>
                {selectedEvent ? (
                  <Link
                    href={`/dashboard/events/${selectedEvent.id}/attendees`}
                    className="shrink-0 font-medium text-primary hover:underline"
                  >
                    Open gate list →
                  </Link>
                ) : null}
              </div>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
