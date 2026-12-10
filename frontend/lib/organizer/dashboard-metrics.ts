import type {
  Audience,
  EventAnalytics,
  EventRow,
  LabelValue,
  OrganizerEarnings,
  OrganizerFunnelRow,
  OrganizerInsight,
  OrganizerOverview,
  OrganizerSettlement,
  SeriesPoint,
  TierAnalytics,
} from '@/lib/api/organizer';
import type { RefundRequest } from '@/lib/api/refund-requests';
import type { TicketKind, TicketTier } from '@/lib/api/types';
import { formatMoney } from '@/lib/discovery/format';
import { TICKET_KINDS } from '@/lib/organizer/wizard/tickets';

export type DatePresetDays = 7 | 30 | 90;

export type CustomDateRange = {
  from: string;
  to: string;
};

/** Today in IST (`Asia/Kolkata`, UTC+05:30), formatted `YYYY-MM-DD`. */
export function istToday(nowMs = Date.now()): string {
  const ist = new Date(nowMs + 5.5 * 60 * 60_000);
  return ist.toISOString().slice(0, 10);
}

/** Inclusive calendar days between two `YYYY-MM-DD` strings. */
export function inclusiveDays(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.max(1, Math.floor(ms / 86_400_000) + 1);
}

/** Add `days` to a `YYYY-MM-DD` date string (UTC calendar arithmetic). */
export function addDaysIso(dateStr: string, days: number): string {
  const base = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(base)) return dateStr;
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Slices a dense `{ date, value }[]` series to match either a custom range
 * (`from <= date <= to`) or the trailing `days` window.
 */
export function sliceSeriesByRange(
  points: readonly SeriesPoint[],
  days: number,
  range: CustomDateRange | null,
): SeriesPoint[] {
  if (points.length === 0) return [];
  if (range) {
    return points.filter((pt) => pt.date >= range.from && pt.date <= range.to);
  }
  return points.slice(-Math.max(1, days));
}

/* ─────────────────────────── Sales Velocity ───────────────────────────── */

export type SalesVelocitySummary = {
  ticketsSoldToday: number;
  avgDailySales: number;
  remainingInventory: number;
  totalCapacity: number;
  totalSold: number;
  pctCapacitySold: number | null;
  activeDaysCount: number;
  windowDays: number;
  estimatedDaysToSellOut: number | null;
  estimatedSellOutDate: string | null;
  /** True when the estimated sell-out occurs after the target event has started. */
  afterEventStart: boolean;
  insufficientHistoryReason: string | null;
};

const MIN_VELOCITY_ACTIVE_DAYS = 2;
const MIN_VELOCITY_TOTAL_SOLD = 3;

export function computeSalesVelocity(input: {
  ticketsSoldToday: number;
  dailyPoints: readonly SeriesPoint[];
  sold: number;
  capacity: number;
  eventStartsAt?: string | null;
  todayIso?: string;
}): SalesVelocitySummary {
  const todayIso = input.todayIso ?? istToday();
  const windowPoints = input.dailyPoints.slice(-14);
  const windowDays = windowPoints.length;
  const totalInWindow = windowPoints.reduce((sum, pt) => sum + Math.max(0, pt.value), 0);
  const activeDaysCount = windowPoints.filter((pt) => pt.value > 0).length;
  const avgDailySales =
    windowDays > 0 ? Math.round((totalInWindow / windowDays) * 10) / 10 : 0;

  const remainingInventory = Math.max(0, input.capacity - input.sold);
  const pctCapacitySold =
    input.capacity > 0 ? Math.round((input.sold / input.capacity) * 1000) / 10 : null;

  let estimatedDaysToSellOut: number | null = null;
  let estimatedSellOutDate: string | null = null;
  let afterEventStart = false;
  let insufficientHistoryReason: string | null = null;

  if (input.capacity <= 0) {
    insufficientHistoryReason = 'No ticket inventory has been configured yet.';
  } else if (remainingInventory === 0) {
    insufficientHistoryReason = 'All allocated ticket capacity is sold out.';
  } else if (
    windowDays === 0 ||
    totalInWindow < MIN_VELOCITY_TOTAL_SOLD ||
    activeDaysCount < MIN_VELOCITY_ACTIVE_DAYS ||
    avgDailySales <= 0
  ) {
    insufficientHistoryReason =
      'Insufficient recent sales history (need at least 2 active selling days in the last 14 days) to estimate sell-out.';
  } else {
    estimatedDaysToSellOut = Math.max(1, Math.ceil(remainingInventory / avgDailySales));
    estimatedSellOutDate = addDaysIso(todayIso, estimatedDaysToSellOut);
    if (input.eventStartsAt) {
      const startIso = input.eventStartsAt.slice(0, 10);
      afterEventStart = estimatedSellOutDate > startIso;
    }
  }

  return {
    ticketsSoldToday: input.ticketsSoldToday,
    avgDailySales,
    remainingInventory,
    totalCapacity: input.capacity,
    totalSold: input.sold,
    pctCapacitySold,
    activeDaysCount,
    windowDays,
    estimatedDaysToSellOut,
    estimatedSellOutDate,
    afterEventStart,
    insufficientHistoryReason,
  };
}

/* ──────────────────────────── Sales Funnel ────────────────────────────── */

export type FunnelStage = {
  id: 'views' | 'started' | 'completed' | 'abandoned';
  label: string;
  count: number | null;
  conversionPct: number | null;
  dropOffPct: number | null;
  note?: string;
};

export type SalesFunnelSummary = {
  scopeLabel: string;
  viewsTracked: boolean;
  stages: FunnelStage[];
  overallConversionPct: number | null;
  checkoutConversionPct: number | null;
  abandonmentPct: number | null;
};

export function computeSalesFunnel(input: {
  selectedEvent: EventRow | null;
  eventAnalytics: EventAnalytics | null;
  funnelRows: readonly OrganizerFunnelRow[];
  bookingsByStatus?: readonly LabelValue[];
}): SalesFunnelSummary {
  if (input.selectedEvent && input.eventAnalytics) {
    const analytics = input.eventAnalytics;
    const views = analytics.engagement?.views ?? null;
    const started = analytics.add_to_cart;
    const completed = analytics.orders;
    const abandoned = Math.max(0, started - completed);

    const viewToCartPct =
      views !== null && views > 0 ? Math.round((started / views) * 1000) / 10 : null;
    const viewDropPct =
      viewToCartPct !== null ? Math.round((100 - viewToCartPct) * 10) / 10 : null;
    const checkoutCvr =
      started > 0 ? Math.round((completed / started) * 1000) / 10 : null;
    const abandonPct =
      started > 0 ? Math.round((abandoned / started) * 1000) / 10 : null;

    return {
      scopeLabel: input.selectedEvent.title,
      viewsTracked: views !== null,
      overallConversionPct: analytics.engagement?.view_cvr_pct ?? null,
      checkoutConversionPct: checkoutCvr,
      abandonmentPct: abandonPct,
      stages: [
        {
          id: 'views',
          label: 'Event Views',
          count: views,
          conversionPct: null,
          dropOffPct: null,
          note:
            views === null
              ? 'Not recorded for this event (view beacon only covers recent page visits).'
              : analytics.engagement.tracked_since
                ? `Tracked since ${analytics.engagement.tracked_since}`
                : undefined,
        },
        {
          id: 'started',
          label: 'Booking Started',
          count: started,
          conversionPct: viewToCartPct,
          dropOffPct: viewDropPct,
          note: views === null ? 'Checkout holds initiated' : undefined,
        },
        {
          id: 'completed',
          label: 'Payment Completed',
          count: completed,
          conversionPct: checkoutCvr,
          dropOffPct: abandonPct,
        },
        {
          id: 'abandoned',
          label: 'Abandoned Bookings',
          count: abandoned,
          conversionPct: null,
          dropOffPct: abandonPct,
          note: 'Expired or cancelled holds',
        },
      ],
    };
  }

  const byStatus = input.bookingsByStatus ?? [];
  const hasGlobalBreakdown = byStatus.length > 0;
  const started = hasGlobalBreakdown
    ? byStatus.reduce((sum, item) => sum + item.value, 0)
    : input.funnelRows.reduce((sum, row) => sum + row.bookings_started, 0);
  const completed = hasGlobalBreakdown
    ? (byStatus.find((item) => item.label === 'paid')?.value ?? 0)
    : input.funnelRows.reduce((sum, row) => sum + row.bookings_paid, 0);
  const abandoned = hasGlobalBreakdown
    ? byStatus
        .filter((item) => item.label === 'expired' || item.label === 'cancelled')
        .reduce((sum, item) => sum + item.value, 0)
    : Math.max(0, started - completed);
  const checkoutCvr = started > 0 ? Math.round((completed / started) * 1000) / 10 : null;
  const abandonPct = started > 0 ? Math.round((abandoned / started) * 1000) / 10 : null;

  return {
    scopeLabel: hasGlobalBreakdown ? 'All Events (all-time)' : 'All Events (loaded portfolio)',
    viewsTracked: false,
    overallConversionPct: null,
    checkoutConversionPct: checkoutCvr,
    abandonmentPct: abandonPct,
    stages: [
      {
        id: 'views',
        label: 'Event Views',
        count: null,
        conversionPct: null,
        dropOffPct: null,
        note: 'Unavailable across All Events — select an individual event to inspect tracked page views.',
      },
      {
        id: 'started',
        label: 'Booking Started',
        count: started,
        conversionPct: null,
        dropOffPct: null,
        note: 'Checkout holds initiated across your events',
      },
      {
        id: 'completed',
        label: 'Payment Completed',
        count: completed,
        conversionPct: checkoutCvr,
        dropOffPct: abandonPct,
      },
      {
        id: 'abandoned',
        label: 'Abandoned Bookings',
        count: abandoned,
        conversionPct: null,
        dropOffPct: abandonPct,
        note: 'Expired or cancelled holds',
      },
    ],
  };
}

/* ────────────────────── Ticket Category Performance ───────────────────── */

export type TicketCategoryRow = {
  id: string;
  ticketKind: TicketKind;
  kindLabel: string;
  name: string;
  isGroupPass: boolean;
  isFreeEntry: boolean;
  /** Standard tickets sold OR group bookings sold for Group Pass. */
  soldUnits: number;
  /** For Group Pass: total individual attendees covered (`Σ people * sold`). */
  attendeesCovered: number;
  remainingUnits: number;
  remainingAttendees: number;
  totalAllocationUnits: number;
  totalAttendeeCapacity: number;
  pctSold: number | null;
  revenueMinor: number | null;
  isPast: boolean;
  isDeleted: boolean;
};

const KIND_LABELS: Record<TicketKind, string> = Object.fromEntries(
  TICKET_KINDS.map((k) => [k.value, k.label]),
) as Record<TicketKind, string>;

export function summarizeTicketCategories(input: {
  rawTiers: readonly TicketTier[];
  tierAnalytics: readonly TierAnalytics[];
  canViewFinance: boolean;
}): TicketCategoryRow[] {
  const analyticsById = new Map(input.tierAnalytics.map((t) => [t.id, t]));
  const rows: TicketCategoryRow[] = [];

  for (const tier of input.rawTiers) {
    const stat = analyticsById.get(tier.id);
    const kind: TicketKind = tier.ticket_kind ?? 'general';
    const isGroupPass = kind === 'group_pass' || (tier.group_options?.length ?? 0) > 0;
    const isFreeEntry = kind === 'free_entry' || tier.price === 0;

    if (isGroupPass && tier.group_options && tier.group_options.length > 0) {
      const hasOptionSold = tier.group_options.some((opt) => typeof opt.sold === 'number');
      const totalGroupCapacity = tier.group_options.reduce(
        (sum, opt) => sum + Math.max(0, opt.quantity),
        0,
      );
      const totalAttendeeCap = tier.group_options.reduce(
        (sum, opt) => sum + Math.max(0, opt.people * opt.quantity),
        0,
      );
      const soldGroupBookings = hasOptionSold
        ? tier.group_options.reduce((sum, opt) => sum + Math.max(0, opt.sold ?? 0), 0)
        : (stat?.orders ?? 0);
      const attendeesCovered = hasOptionSold
        ? tier.group_options.reduce(
            (sum, opt) => sum + Math.max(0, opt.people * (opt.sold ?? 0)),
            0,
          )
        : (stat?.seats ?? tier.sold);
      const remainingBookings = Math.max(0, totalGroupCapacity - soldGroupBookings);
      const remainingAttendees = Math.max(0, tier.available);
      const pctSold =
        totalAttendeeCap > 0
          ? Math.round((attendeesCovered / totalAttendeeCap) * 1000) / 10
          : null;

      rows.push({
        id: tier.id,
        ticketKind: 'group_pass',
        kindLabel: KIND_LABELS.group_pass,
        name: tier.name,
        isGroupPass: true,
        isFreeEntry: false,
        soldUnits: soldGroupBookings,
        attendeesCovered,
        remainingUnits: remainingBookings,
        remainingAttendees,
        totalAllocationUnits: totalGroupCapacity,
        totalAttendeeCapacity: totalAttendeeCap,
        pctSold,
        revenueMinor: input.canViewFinance
          ? (stat?.charged_minor ?? stat?.revenue_minor ?? null)
          : null,
        isPast: Boolean(stat?.is_past),
        isDeleted: Boolean(stat?.is_deleted),
      });
      continue;
    }

    const sold = stat?.sold ?? tier.sold;
    const remaining = Math.max(0, tier.available);
    const pctSold =
      tier.quantity > 0 ? Math.round((sold / tier.quantity) * 1000) / 10 : null;

    rows.push({
      id: tier.id,
      ticketKind: kind,
      kindLabel: KIND_LABELS[kind] ?? 'General Admission',
      name: tier.name,
      isGroupPass: false,
      isFreeEntry,
      soldUnits: sold,
      attendeesCovered: sold,
      remainingUnits: remaining,
      remainingAttendees: remaining,
      totalAllocationUnits: tier.quantity,
      totalAttendeeCapacity: tier.quantity,
      pctSold,
      revenueMinor: input.canViewFinance
        ? isFreeEntry
          ? 0
          : (stat?.charged_minor ?? stat?.revenue_minor ?? sold * tier.price)
        : null,
      isPast: Boolean(stat?.is_past),
      isDeleted: Boolean(stat?.is_deleted),
    });
  }

  // Include deleted/past tiers present in analytics but no longer in rawTiers
  const rawIds = new Set(input.rawTiers.map((t) => t.id));
  for (const stat of input.tierAnalytics) {
    if (rawIds.has(stat.id)) continue;
    const pctSold =
      stat.quantity > 0 ? Math.round((stat.sold / stat.quantity) * 1000) / 10 : null;
    rows.push({
      id: stat.id,
      ticketKind: 'custom',
      kindLabel: 'Archived Tier',
      name: stat.name,
      isGroupPass: false,
      isFreeEntry: stat.price_minor === 0,
      soldUnits: stat.sold,
      attendeesCovered: stat.seats || stat.sold,
      remainingUnits: Math.max(0, stat.quantity - stat.sold - stat.reserved),
      remainingAttendees: Math.max(0, stat.quantity - stat.sold - stat.reserved),
      totalAllocationUnits: stat.quantity,
      totalAttendeeCapacity: stat.quantity,
      pctSold,
      revenueMinor: input.canViewFinance ? stat.charged_minor : null,
      isPast: stat.is_past,
      isDeleted: stat.is_deleted,
    });
  }

  return rows;
}

/* ──────────────────────── Finance & Settlements ───────────────────────── */

export type SettlementsSummary = {
  grossTotal: number;
  platformFeeTotal: number;
  refundsTotal: number;
  netTotal: number;
  pendingPayoutTotal: number;
  paidOutTotal: number;
  pendingCount: number;
  paidCount: number;
  failedCount: number;
  nextReleaseAt: string | null;
};

export function summarizeSettlements(
  rows: readonly OrganizerSettlement[],
): SettlementsSummary {
  let grossTotal = 0;
  let platformFeeTotal = 0;
  let refundsTotal = 0;
  let netTotal = 0;
  let pendingPayoutTotal = 0;
  let paidOutTotal = 0;
  let pendingCount = 0;
  let paidCount = 0;
  let failedCount = 0;
  let nextReleaseAt: string | null = null;

  for (const row of rows) {
    grossTotal += row.gross;
    platformFeeTotal += row.platform_fee;
    refundsTotal += row.refunds;
    netTotal += row.net;

    if (row.status === 'paid') {
      paidCount += 1;
      paidOutTotal += row.net;
    } else if (row.status === 'failed') {
      failedCount += 1;
      pendingPayoutTotal += Math.max(0, row.net);
    } else if (row.status === 'pending' && row.net > 0) {
      pendingCount += 1;
      pendingPayoutTotal += row.net;
      if (row.releasable_at) {
        if (!nextReleaseAt || Date.parse(row.releasable_at) < Date.parse(nextReleaseAt)) {
          nextReleaseAt = row.releasable_at;
        }
      }
    }
  }

  return {
    grossTotal,
    platformFeeTotal,
    refundsTotal,
    netTotal,
    pendingPayoutTotal,
    paidOutTotal,
    pendingCount,
    paidCount,
    failedCount,
    nextReleaseAt,
  };
}

/* ─────────────────────────── Business Insights ────────────────────────── */

export type InsightSeverity = 'critical' | 'warning' | 'info';

export type DashboardInsight = {
  id: string;
  severity: InsightSeverity;
  title: string;
  explanation: string;
  metric: string;
  href: string;
  actionLabel: string;
};

const SEVERITY_RANK: Record<InsightSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export function deriveBusinessInsights(input: {
  overview: OrganizerOverview | null | undefined;
  earnings: OrganizerEarnings | null | undefined;
  eventRows: readonly EventRow[];
  pendingRefundRequests: readonly RefundRequest[];
  settlements: readonly OrganizerSettlement[];
  audience: Audience | null | undefined;
  serverInsights: readonly OrganizerInsight[];
  selectedEvent: EventRow | null;
  ticketCategories: readonly TicketCategoryRow[];
  canViewFinance: boolean;
  nowMs?: number;
}): DashboardInsight[] {
  const nowMs = input.nowMs ?? Date.now();
  const list: DashboardInsight[] = [];
  const filteredEvents = input.selectedEvent ? [input.selectedEvent] : input.eventRows;

  // 1. Rejected events requiring fixes
  const rejected = filteredEvents.filter((e) => e.status === 'rejected');
  if (rejected.length > 0) {
    const first = rejected[0];
    list.push({
      id: `rejected-${first.id}`,
      severity: 'critical',
      title:
        rejected.length === 1
          ? `“${first.title}” requires changes`
          : `${rejected.length} events were sent back`,
      explanation:
        first.moderation_note ||
        'Event submission was returned by moderation and is not currently on sale.',
      metric: `${rejected.length} rejected`,
      href: `/dashboard/events?event=${first.id}`,
      actionLabel: 'Review & resubmit',
    });
  }

  // 2. Failed settlements
  if (input.canViewFinance) {
    const failedSettlements = input.settlements.filter(
      (s) => s.status === 'failed' && (!input.selectedEvent || s.event_id === input.selectedEvent.id),
    );
    if (failedSettlements.length > 0) {
      const owed = failedSettlements.reduce((s, r) => s + Math.max(0, r.net), 0);
      list.push({
        id: 'failed-payouts',
        severity: 'critical',
        title: `${failedSettlements.length} payout transfer${failedSettlements.length === 1 ? '' : 's'} failed`,
        explanation:
          'Settlement funds are still owed to your account and need support/payout-account follow-up.',
        metric: formatMoney(owed),
        href: '/dashboard/payouts',
        actionLabel: 'Inspect payouts',
      });
    }
  }

  // 3. Pending refund requests
  const matchingRefunds = input.selectedEvent
    ? input.pendingRefundRequests.filter((r) => r.event_id === input.selectedEvent!.id)
    : input.pendingRefundRequests;
  if (matchingRefunds.length > 0) {
    const totalPendingMinor = matchingRefunds.reduce(
      (sum, r) => sum + (r.booking_total_minor ?? 0),
      0,
    );
    list.push({
      id: 'pending-refunds',
      severity: 'warning',
      title: `${matchingRefunds.length} refund request${matchingRefunds.length === 1 ? '' : 's'} awaiting decision`,
      explanation: `Customers requested refunds${input.selectedEvent ? ` for ${input.selectedEvent.title}` : ''}. Approve or decline with a clear reason.`,
      metric: input.canViewFinance ? formatMoney(totalPendingMinor) : `${matchingRefunds.length} open`,
      href: '/dashboard/refunds',
      actionLabel: 'Review requests',
    });
  }

  // 4. Upcoming live events with zero or low sales
  const fourteenDaysMs = nowMs + 14 * 86_400_000;
  const zeroSaleLive = filteredEvents.filter(
    (e) =>
      e.status === 'live' &&
      Date.parse(e.starts_at) > nowMs &&
      e.capacity > 0 &&
      e.sold === 0,
  );
  if (zeroSaleLive.length > 0) {
    const soonest = zeroSaleLive[0];
    const daysLeft = Math.max(1, Math.ceil((Date.parse(soonest.starts_at) - nowMs) / 86_400_000));
    list.push({
      id: `zero-sales-${soonest.id}`,
      severity: daysLeft <= 7 ? 'critical' : 'warning',
      title: `“${soonest.title}” has not received any bookings`,
      explanation: `Starts in ${daysLeft} day${daysLeft === 1 ? '' : 's'} with ${soonest.capacity} capacity unsold. Consider sharing partner links or a promo code.`,
      metric: `0 / ${soonest.capacity} sold`,
      href: '/dashboard/promotions',
      actionLabel: 'Create promotion',
    });
  } else {
    const lowSaleUpcoming = filteredEvents.find((e) => {
      const startMs = Date.parse(e.starts_at);
      return (
        e.status === 'live' &&
        startMs > nowMs &&
        startMs <= fourteenDaysMs &&
        e.capacity > 0 &&
        e.sold / e.capacity < 0.25
      );
    });
    if (lowSaleUpcoming) {
      const pct = Math.round((lowSaleUpcoming.sold / lowSaleUpcoming.capacity) * 100);
      list.push({
        id: `low-sales-${lowSaleUpcoming.id}`,
        severity: 'warning',
        title: `Upcoming “${lowSaleUpcoming.title}” has low ticket sales`,
        explanation: `Only ${lowSaleUpcoming.sold} of ${lowSaleUpcoming.capacity} tickets sold ahead of event day.`,
        metric: `${pct}% filled`,
        href: `/dashboard/events/${lowSaleUpcoming.id}/analytics`,
        actionLabel: 'View event analytics',
      });
    }
  }

  // 5. Nearly sold-out ticket category or event
  const scarceTier = input.ticketCategories.find(
    (tier) =>
      !tier.isPast &&
      !tier.isDeleted &&
      tier.totalAllocationUnits > 0 &&
      tier.remainingUnits > 0 &&
      (tier.remainingUnits <= 10 || (tier.pctSold ?? 0) >= 85),
  );
  if (scarceTier) {
    list.push({
      id: `scarce-tier-${scarceTier.id}`,
      severity: 'info',
      title: `Ticket category “${scarceTier.name}” is almost sold out`,
      explanation: `${scarceTier.remainingUnits} ${scarceTier.isGroupPass ? 'group booking(s)' : 'ticket(s)'} remaining before this category reaches full capacity.`,
      metric: `${scarceTier.pctSold ?? 0}% sold`,
      href: input.selectedEvent
        ? `/dashboard/events/${input.selectedEvent.id}/edit`
        : '/dashboard/events',
      actionLabel: 'Manage tickets',
    });
  } else {
    const sellingFastEvent = filteredEvents.find(
      (e) =>
        e.status === 'live' &&
        e.capacity > 0 &&
        e.sold < e.capacity &&
        e.sold / e.capacity >= 0.85,
    );
    if (sellingFastEvent) {
      const left = sellingFastEvent.capacity - sellingFastEvent.sold;
      list.push({
        id: `fast-event-${sellingFastEvent.id}`,
        severity: 'info',
        title: `“${sellingFastEvent.title}” is selling fast`,
        explanation: `Only ${left} ticket${left === 1 ? '' : 's'} remaining across all tiers.`,
        metric: `${Math.round((sellingFastEvent.sold / sellingFastEvent.capacity) * 100)}% sold`,
        href: `/dashboard/events/${sellingFastEvent.id}/analytics`,
        actionLabel: 'Inspect sales',
      });
    }
  }

  // 6. Sales trend vs prior period (Global only)
  if (!input.selectedEvent && input.canViewFinance && input.earnings?.month_change_pct != null) {
    const pct = input.earnings.month_change_pct;
    if (pct >= 10) {
      list.push({
        id: 'month-surge',
        severity: 'info',
        title: 'Monthly sales are increasing vs prior period',
        explanation: `Revenue over the first ${input.earnings.comparison_days} day(s) of this month is up compared to the same span last month.`,
        metric: `+${pct}% MoM`,
        href: '/dashboard/analytics',
        actionLabel: 'Open Analytics',
      });
    } else if (pct <= -15) {
      list.push({
        id: 'month-dip',
        severity: 'warning',
        title: 'Monthly sales are trailing last month',
        explanation: `Revenue over the first ${input.earnings.comparison_days} day(s) of this month is down vs the same span last month.`,
        metric: `${pct}% MoM`,
        href: '/dashboard/campaigns',
        actionLabel: 'Reach past buyers',
      });
    }
  }

  // 7. Repeat customer activity
  if (!input.selectedEvent && input.audience && input.audience.repeat_pct != null && input.audience.repeat_customers > 0) {
    list.push({
      id: 'repeat-customers',
      severity: 'info',
      title: 'Repeat customer activity across your events',
      explanation: `${input.audience.repeat_customers} returning buyer${input.audience.repeat_customers === 1 ? '' : 's'} booked more than one event with your organisation.`,
      metric: `${input.audience.repeat_pct}% repeat`,
      href: '/dashboard/customers?segment=repeat',
      actionLabel: 'View repeat buyers',
    });
  }

  // 8. Backend pattern insights (`GET /organizer/insights`, sample >= 20)
  for (const srv of input.serverInsights.slice(0, 2)) {
    list.push({
      id: `srv-${srv.kind}-${srv.key}`,
      severity: 'info',
      title: srv.label,
      explanation: `Observed from ${srv.sample_size.toLocaleString('en-IN')} historical bookings.`,
      metric: `${srv.sample_size} bookings`,
      href: '/dashboard/analytics',
      actionLabel: 'Explore breakdown',
    });
  }

  return list.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}
