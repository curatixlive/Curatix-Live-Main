import { describe, expect, it } from 'vitest';
import {
  computeSalesFunnel,
  computeSalesVelocity,
  deriveBusinessInsights,
  sliceSeriesByRange,
  summarizeSettlements,
  summarizeTicketCategories,
} from './dashboard-metrics';
import type { EventRow, OrganizerSettlement, TierAnalytics } from '@/lib/api/organizer';
import type { TicketTier } from '@/lib/api/types';

const BASE_EVENT: EventRow = {
  id: 'evt-1',
  title: 'Indie Night Live',
  status: 'live',
  venue: 'Blue Room',
  city: 'Hyderabad',
  starts_at: '2026-12-25T18:00:00Z',
  ends_at: '2026-12-25T21:00:00Z',
  poster_url: '',
  organization_id: 'org-1',
  organization_name: 'Curatix Live',
  organization_verified_level: 'verified',
  ticket_type_count: 2,
  capacity: 100,
  sold: 40,
  revenue_minor: 400_000,
  checkins: 0,
  waitlist: 5,
  from_price_minor: 10_000,
  tickets_available: 60,
  version: 1,
  created_at: '2026-12-01T10:00:00Z',
  moderation_note: '',
  submitted_at: null,
};

describe('dashboard-metrics', () => {
  it('computes estimated sell-out date when trailing velocity meets threshold', () => {
    const dailyPoints = [
      { date: '2026-12-05', value: 10 },
      { date: '2026-12-06', value: 10 },
      { date: '2026-12-07', value: 10 },
      { date: '2026-12-08', value: 10 },
      { date: '2026-12-09', value: 0 },
      { date: '2026-12-10', value: 0 },
    ];
    const result = computeSalesVelocity({
      ticketsSoldToday: 0,
      dailyPoints,
      sold: 40,
      capacity: 100,
      eventStartsAt: '2026-12-25T18:00:00Z',
      todayIso: '2026-12-10',
    });

    // 40 tickets over 6 days = 6.7/day; 60 remaining -> ceil(60 / 6.7) = 9 days -> 2026-12-19
    expect(result.avgDailySales).toBe(6.7);
    expect(result.remainingInventory).toBe(60);
    expect(result.pctCapacitySold).toBe(40);
    expect(result.estimatedDaysToSellOut).toBe(9);
    expect(result.estimatedSellOutDate).toBe('2026-12-19');
    expect(result.afterEventStart).toBe(false);
    expect(result.insufficientHistoryReason).toBeNull();
  });

  it('refuses sell-out estimate when recent active selling history is insufficient', () => {
    const result = computeSalesVelocity({
      ticketsSoldToday: 2,
      dailyPoints: [{ date: '2026-12-10', value: 2 }],
      sold: 2,
      capacity: 100,
      todayIso: '2026-12-10',
    });
    expect(result.estimatedSellOutDate).toBeNull();
    expect(result.insufficientHistoryReason).toContain('Insufficient recent sales history');
  });

  it('separates Group Pass group bookings sold from individual attendees covered', () => {
    const rawTiers: TicketTier[] = [
      {
        id: 't-group',
        event_id: 'evt-1',
        slot_id: null,
        name: 'Friends Bundle',
        ticket_kind: 'group_pass',
        description: '',
        perks: [],
        position: 0,
        price: 19_900,
        effective_price: 19_900,
        current_phase: null,
        next_price: null,
        phases: [],
        quantity: 190, // total attendee capacity (2*50 + 3*30)
        sold: 16,
        available: 174,
        sale_start: null,
        sale_end: null,
        min_per_order: 1,
        max_per_order: 5,
        group_options: [
          { id: 'g1', people: 2, price_minor: 19_900, quantity: 50, sold: 5 },
          { id: 'g2', people: 3, price_minor: 29_900, quantity: 30, sold: 2 },
        ],
        is_on_sale: true,
        version: 1,
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 't-free',
        event_id: 'evt-1',
        slot_id: null,
        name: 'Community RSVP',
        ticket_kind: 'free_entry',
        description: '',
        perks: [],
        position: 1,
        price: 0,
        effective_price: 0,
        current_phase: null,
        next_price: null,
        phases: [],
        quantity: 50,
        sold: 20,
        available: 30,
        sale_start: null,
        sale_end: null,
        max_per_order: 4,
        is_on_sale: true,
        version: 1,
        created_at: '2026-12-01T10:00:00Z',
      },
    ];
    const analyticsTiers: TierAnalytics[] = [
      {
        id: 't-group',
        name: 'Friends Bundle',
        price_minor: 19_900,
        quantity: 190,
        sold: 16,
        reserved: 0,
        revenue_minor: 318_400,
        orders: 7,
        seats: 16,
        charged_minor: 159_300,
        per_person_minor: 9_956,
        is_past: false,
        is_deleted: false,
      },
    ];

    const rows = summarizeTicketCategories({
      rawTiers,
      tierAnalytics: analyticsTiers,
      canViewFinance: true,
    });

    expect(rows).toHaveLength(2);
    // Group pass: 5 + 2 = 7 bookings sold, 5*2 + 2*3 = 16 attendees covered (NOT 7!)
    expect(rows[0].isGroupPass).toBe(true);
    expect(rows[0].soldUnits).toBe(7);
    expect(rows[0].attendeesCovered).toBe(16);
    expect(rows[0].totalAllocationUnits).toBe(80);
    expect(rows[0].totalAttendeeCapacity).toBe(190);
    expect(rows[0].remainingUnits).toBe(73);
    expect(rows[0].revenueMinor).toBe(159_300);

    expect(rows[1].isFreeEntry).toBe(true);
    expect(rows[1].revenueMinor).toBe(0);

    const masked = summarizeTicketCategories({
      rawTiers,
      tierAnalytics: analyticsTiers,
      canViewFinance: false,
    });
    expect(masked[0].revenueMinor).toBeNull();
    expect(masked[1].revenueMinor).toBeNull();
  });

  it('marks Event Views unavailable in global funnel without inventing zeros', () => {
    const globalFunnel = computeSalesFunnel({
      selectedEvent: null,
      eventAnalytics: null,
      funnelRows: [
        {
          id: 'evt-1',
          title: 'Show',
          status: 'live',
          starts_at: '2026-12-25T18:00:00Z',
          bookings_started: 20,
          bookings_paid: 15,
          conversion_pct: 75,
          capacity: 100,
          tickets_sold: 30,
          quota_fill_pct: 30,
          revenue_minor: 100_000,
          paying_attendees: 15,
          repeat_attendee_pct: 20,
        },
      ],
    });
    expect(globalFunnel.viewsTracked).toBe(false);
    expect(globalFunnel.stages[0].count).toBeNull();
    expect(globalFunnel.stages[1].count).toBe(20);
    expect(globalFunnel.stages[2].count).toBe(15);
    expect(globalFunnel.stages[3].count).toBe(5);
    expect(globalFunnel.checkoutConversionPct).toBe(75);

    const breakdownFunnel = computeSalesFunnel({
      selectedEvent: null,
      eventAnalytics: null,
      funnelRows: [],
      bookingsByStatus: [
        { label: 'paid', value: 15 },
        { label: 'cancelled', value: 1 },
        { label: 'expired', value: 1 },
        { label: 'reserved', value: 1 },
      ],
    });
    expect(breakdownFunnel.stages[1].count).toBe(18);
    expect(breakdownFunnel.stages[2].count).toBe(15);
    expect(breakdownFunnel.stages[3].count).toBe(2);
  });

  it('summarizes settlements and identifies earliest pending release date', () => {
    const rows: OrganizerSettlement[] = [
      {
        id: 's1',
        event_id: 'e1',
        event_title: 'Past Event',
        status: 'paid',
        gross: 10_000,
        platform_fee: 400,
        refunds: 0,
        net: 9_600,
        releasable_at: '2026-12-02T00:00:00Z',
        payout_at: '2026-12-03T00:00:00Z',
        provider_ref: 'trf_1',
        created_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 's2',
        event_id: 'e2',
        event_title: 'Pending Late',
        status: 'pending',
        gross: 20_000,
        platform_fee: 800,
        refunds: 2_000,
        net: 17_200,
        releasable_at: '2026-12-28T00:00:00Z',
        payout_at: null,
        provider_ref: '',
        created_at: '2026-12-08T00:00:00Z',
      },
      {
        id: 's3',
        event_id: 'e3',
        event_title: 'Pending Soon',
        status: 'pending',
        gross: 5_000,
        platform_fee: 200,
        refunds: 0,
        net: 4_800,
        releasable_at: '2026-12-15T00:00:00Z',
        payout_at: null,
        provider_ref: '',
        created_at: '2026-12-09T00:00:00Z',
      },
    ];
    const summary = summarizeSettlements(rows);
    expect(summary.grossTotal).toBe(35_000);
    expect(summary.platformFeeTotal).toBe(1_400);
    expect(summary.refundsTotal).toBe(2_000);
    expect(summary.netTotal).toBe(31_600);
    expect(summary.paidOutTotal).toBe(9_600);
    expect(summary.pendingPayoutTotal).toBe(22_000);
    expect(summary.nextReleaseAt).toBe('2026-12-15T00:00:00Z');
  });

  it('derives deterministic insights sorted by severity and respects finance permissions', () => {
    const zeroEvent: EventRow = {
      ...BASE_EVENT,
      id: 'evt-zero',
      title: 'Empty Show',
      sold: 0,
      starts_at: '2026-12-13T18:00:00Z',
    };
    const rejectedEvent: EventRow = {
      ...BASE_EVENT,
      id: 'evt-rej',
      title: 'Blocked Show',
      status: 'rejected',
      moderation_note: 'Upload high-res banner.',
    };

    const insights = deriveBusinessInsights({
      overview: null,
      earnings: {
        lifetime_revenue_minor: 500_000,
        lifetime_tickets: 50,
        lifetime_attendees: 30,
        avg_revenue_per_attendee_minor: 16_667,
        month_revenue_minor: 300_000,
        month_change_pct: 22,
        comparison_days: 10,
        generated_at: '2026-12-10T00:00:00Z',
      },
      eventRows: [rejectedEvent, zeroEvent],
      pendingRefundRequests: [],
      settlements: [],
      audience: { customers: 10, repeat_customers: 4, repeat_pct: 40 },
      serverInsights: [],
      selectedEvent: null,
      ticketCategories: [],
      canViewFinance: false,
      nowMs: Date.parse('2026-12-10T00:00:00Z'),
    });

    expect(insights[0].severity).toBe('critical');
    expect(insights[0].id).toContain('rejected');
    expect(insights.some((i) => i.id.includes('zero-sales'))).toBe(true);
    // Finance-based month surge insight must NOT be exposed when canViewFinance === false
    expect(insights.some((i) => i.id === 'month-surge')).toBe(false);
  });

  it('slices series cleanly for custom ranges and trailing days', () => {
    const pts = [
      { date: '2026-12-01', value: 1 },
      { date: '2026-12-02', value: 2 },
      { date: '2026-12-03', value: 3 },
      { date: '2026-12-04', value: 4 },
    ];
    expect(sliceSeriesByRange(pts, 2, null)).toEqual([
      { date: '2026-12-03', value: 3 },
      { date: '2026-12-04', value: 4 },
    ]);
    expect(sliceSeriesByRange(pts, 30, { from: '2026-12-02', to: '2026-12-03' })).toEqual([
      { date: '2026-12-02', value: 2 },
      { date: '2026-12-03', value: 3 },
    ]);
  });
});
