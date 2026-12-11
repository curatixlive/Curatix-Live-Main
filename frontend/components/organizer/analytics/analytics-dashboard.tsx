'use client';

import * as React from 'react';
import { useEventAnalytics } from '@/lib/organizer/queries';
import { ErrorState, Skeleton } from '../primitives';
import { AttendeeCheckinsList } from './attendee-checkins-list';
import { AudienceAndFeedback } from './audience-and-feedback';
import { AuditLogsTables } from './audit-logs-tables';
import { BookingTrendsChart } from './booking-trends-chart';
import { CoreMetricsGrid, EventHeader } from './core-metrics-grid';
import { SalesTimeline, type TimelineWindow } from './sales-timeline';
import { RevenueAndAttendance } from './revenue-and-attendance';

/**
 * One event, everything known about it — a vertical stack of cards.
 *
 * ── THE ORDER IS THE REFERENCE'S, AND IT IS THE ORDER QUESTIONS ARRIVE ────
 *
 *   1. The event, and its six core figures      is anybody looking, and buying
 *   2. Revenue, then attendance                 what came in, who came
 *   3. Booking insights and the window chart    when they bought
 *   4. Price timeline, feature log, tiers,      how the PRICE did
 *      group offers, coupons
 *   5. Audience and feedback                    who they were, what they said
 *   6. The attendee list                        every one of them, by name
 *
 * ── NOTHING ON THIS PAGE IS A NUMBER THE SERVER DID NOT SEND ─────────────
 *
 * The one division here is the booking-window average, taken over the days the
 * range shows. Everything else — every rate, every share — comes computed from
 * real rows, and is `null` rather than 0 when it has no denominator. The page
 * used to end with a "Not measured yet" list; each thing on it is measured now,
 * and the few the reference shows that this platform cannot know are labelled
 * for what they actually measure rather than faked (see each section).
 */
export function AnalyticsDashboard({ eventId }: { eventId: string }) {
  const [days, setDays] = React.useState<TimelineWindow>(30);
  const analytics = useEventAnalytics(eventId, days);

  if (analytics.isError) {
    return (
      <ErrorState
        message="Could not load this event's analytics."
        onRetry={() => void analytics.refetch()}
      />
    );
  }

  if (analytics.isPending) return <LoadingShape />;

  const data = analytics.data;
  const showAttendees = data.permissions?.can_view_attendees !== false;
  const sections = [
    { id: 'overview', label: 'Overview' },
    { id: 'sales', label: 'Sales & Attendance' },
    { id: 'booking', label: 'Booking Trends' },
    { id: 'pricing', label: data.finance_hidden ? 'Tiers' : 'Pricing & Tiers' },
    { id: 'audience', label: 'Audience' },
    ...(showAttendees ? [{ id: 'attendees', label: 'Attendees' }] : []),
  ];
  return (
    <div className="flex w-full min-w-0 flex-col gap-8 pb-8">
      <EventHeader
        data={data}
        eventId={eventId}
        onRefresh={() => void analytics.refetch()}
        refreshing={analytics.isFetching}
      />
      {data.finance_hidden ? (
        <p className="rounded-xl border border-border bg-surface px-card py-3 text-body-sm text-muted-foreground">
          You are helping run this event as a co-host. Revenue, refunds and payouts are hidden — the
          host can share them with you.
        </p>
      ) : null}
      <SectionNav sections={sections} />
      <div id="overview" className="scroll-mt-36">
        <CoreMetricsGrid data={data} />
      </div>
      <div id="sales" className="flex scroll-mt-36 flex-col gap-8">
        <RevenueAndAttendance data={data} eventId={eventId} />
        {data.finance_hidden ? null : (
          <SalesTimeline
            data={data}
            days={days}
            onDaysChange={setDays}
            loading={analytics.isFetching}
          />
        )}
      </div>
      <div id="booking" className="scroll-mt-36">
        <BookingTrendsChart data={data} />
      </div>
      <div id="pricing" className="scroll-mt-36">
        <AuditLogsTables data={data} eventId={eventId} />
      </div>
      <div id="audience" className="scroll-mt-36">
        <AudienceAndFeedback data={data} eventId={eventId} />
      </div>
      {/* Not mounted for a co-host without the attendees right: the request would 404. */}
      {showAttendees ? (
        <div id="attendees" className="scroll-mt-36">
          <AttendeeCheckinsList eventId={eventId} mode="embedded" />
        </div>
      ) : null}
    </div>
  );
}

function LoadingShape() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-6" aria-busy="true">
      <span className="sr-only">Loading analytics…</span>
      <Skeleton className="h-9 w-3/4" />
      <Skeleton className="h-5 w-1/2" />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-32 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}

/** Jump links, sticky under the dashboard header; a long page needs a way around it. */
function SectionNav({ sections }: { sections: { id: string; label: string }[] }) {
  return (
    <nav
      aria-label="Analytics sections"
      className="sticky top-[4.5rem] z-10 -mx-1 overflow-x-auto bg-background/95 px-1 py-2 backdrop-blur [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <ul className="flex w-max gap-2">
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              className="inline-flex h-control items-center rounded-full border border-border bg-surface px-3 text-body-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {section.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
