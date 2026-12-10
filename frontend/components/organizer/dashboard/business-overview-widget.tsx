'use client';

import * as React from 'react';
import { Percent, Receipt, Ticket, Wallet } from 'lucide-react';
import { StatCard, StatCardSkeleton } from '@/components/ui';
import { formatMoney } from '@/lib/discovery/format';
import type {
  EventAnalytics,
  EventRow,
  LabelValue,
  OrganizerEarnings,
  OrganizerFunnelRow,
  OrganizerOverview,
} from '@/lib/api/organizer';
import { ErrorState, Panel } from '@/components/organizer/primitives';

/**
 * Section A — Business Overview
 *
 * Uses the unified `Panel` card header + 4 equal-height `StatCard`s so this top
 * band matches every downstream widget cleanly on desktop, tablet, and mobile
 * (1-col below 390px to avoid label truncation, 2-col on >=390px, 4-col on lg+).
 */
export function BusinessOverviewWidget({
  overview,
  earnings,
  bookingsByStatus,
  funnelRows,
  selectedEvent,
  eventAnalytics,
  loading,
  error,
  onRetry,
  canViewFinance,
}: {
  overview: OrganizerOverview | undefined;
  earnings: OrganizerEarnings | undefined;
  bookingsByStatus?: readonly LabelValue[];
  funnelRows: readonly OrganizerFunnelRow[];
  selectedEvent: EventRow | null;
  eventAnalytics: EventAnalytics | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  canViewFinance: boolean;
}) {
  const isSingleEvent = Boolean(selectedEvent);
  const financeMasked = !canViewFinance || Boolean(isSingleEvent && eventAnalytics?.finance_hidden);

  const totalRevenueMinor = isSingleEvent
    ? (eventAnalytics?.revenue_minor ?? selectedEvent?.revenue_minor ?? 0)
    : (earnings?.lifetime_revenue_minor ?? 0);

  const paidFromBreakdown = bookingsByStatus?.find((b) => b.label === 'paid')?.value;
  const totalBookings = isSingleEvent
    ? (eventAnalytics?.orders ?? 0)
    : typeof paidFromBreakdown === 'number'
      ? paidFromBreakdown
      : funnelRows.reduce((sum, r) => sum + r.bookings_paid, 0);

  const totalTicketsSold = isSingleEvent
    ? (eventAnalytics?.sold ?? selectedEvent?.sold ?? 0)
    : (earnings?.lifetime_tickets ?? 0);

  const totalCapacity = isSingleEvent
    ? (eventAnalytics?.capacity ?? selectedEvent?.capacity ?? 0)
    : 0;

  const conversionPct = isSingleEvent
    ? (eventAnalytics?.conversion_pct ?? null)
    : (overview?.conversion_pct ?? null);

  const monthDelta =
    !isSingleEvent && earnings?.month_change_pct !== null && earnings?.month_change_pct !== undefined
      ? {
          value: earnings.month_change_pct,
          label: `month (${earnings.comparison_days}d) vs prior`,
        }
      : null;

  const bookingsDelta =
    !isSingleEvent && overview?.bookings_change_pct !== null && overview?.bookings_change_pct !== undefined
      ? {
          value: overview.bookings_change_pct,
          label: 'today vs yesterday',
        }
      : null;

  const ticketsDelta =
    !isSingleEvent &&
    overview?.tickets_change_pct !== null &&
    overview?.tickets_change_pct !== undefined
      ? {
          value: overview.tickets_change_pct,
          label: 'today vs yesterday',
        }
      : null;

  const conversionDelta =
    !isSingleEvent &&
    overview?.conversion_change_pct !== null &&
    overview?.conversion_change_pct !== undefined
      ? {
          value: overview.conversion_change_pct,
          label: 'today vs yesterday',
          unit: ' pts',
        }
      : null;

  return (
    <Panel
      id="dashboard-overview"
      title="Business Overview"
      subtitle={
        isSingleEvent
          ? `Event: ${selectedEvent?.title}`
          : 'Lifetime totals & daily momentum across your events'
      }
      className="h-full"
    >
      <div className="p-card">
        {error ? (
          <ErrorState message="Could not load business overview." onRetry={onRetry} />
        ) : loading ? (
          <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2 lg:grid-cols-4">
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2 lg:grid-cols-4">
            <StatCard
              emphasis="badge"
              label="Gross Revenue"
              value={financeMasked ? 'Restricted' : formatMoney(totalRevenueMinor)}
              trend={financeMasked ? null : monthDelta}
              hint={
                financeMasked
                  ? 'Requires finance access'
                  : isSingleEvent
                    ? 'Paid before payout split'
                    : `${formatMoney(earnings?.month_revenue_minor ?? 0)} this month`
              }
              icon={<Wallet className="size-4" aria-hidden />}
              href={financeMasked ? undefined : '/dashboard/payouts'}
            />

            <StatCard
              emphasis="badge"
              label="Total Bookings"
              value={totalBookings.toLocaleString('en-IN')}
              trend={bookingsDelta}
              hint={
                isSingleEvent
                  ? `${eventAnalytics?.add_to_cart ?? 0} checkouts started`
                  : `${overview?.bookings_today ?? 0} paid today`
              }
              icon={<Receipt className="size-4" aria-hidden />}
              href={
                selectedEvent
                  ? `/dashboard/bookings?event_id=${selectedEvent.id}`
                  : '/dashboard/bookings'
              }
            />

            <StatCard
              emphasis="badge"
              label="Tickets Sold"
              value={totalTicketsSold.toLocaleString('en-IN')}
              trend={ticketsDelta}
              progress={
                isSingleEvent && totalCapacity > 0
                  ? {
                      value: Math.min(1, totalTicketsSold / totalCapacity),
                      caption: `${Math.round((totalTicketsSold / totalCapacity) * 100)}% filled`,
                      trailing: `${Math.max(0, totalCapacity - totalTicketsSold)} left`,
                      label: `${totalTicketsSold} of ${totalCapacity} tickets sold`,
                    }
                  : undefined
              }
              hint={
                isSingleEvent
                  ? undefined
                  : `${overview?.tickets_sold_today ?? 0} sold today · ${overview?.events_upcoming ?? 0} live`
              }
              icon={<Ticket className="size-4" aria-hidden />}
              href={
                selectedEvent
                  ? `/dashboard/events?event=${selectedEvent.id}`
                  : '/dashboard/events'
              }
            />

            <StatCard
              emphasis="badge"
              label="Conversion Rate"
              value={conversionPct === null ? '—' : `${conversionPct}%`}
              trend={conversionDelta}
              hint={
                conversionPct === null
                  ? isSingleEvent
                    ? 'No checkouts started yet'
                    : 'No checkouts started today'
                  : 'Paid vs started checkouts'
              }
              icon={<Percent className="size-4" aria-hidden />}
              href={
                selectedEvent
                  ? `/dashboard/events/${selectedEvent.id}/analytics`
                  : '/dashboard/analytics'
              }
            />
          </div>
        )}
      </div>
    </Panel>
  );
}
