import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockState = vi.hoisted(() => ({
  isOrganizer: true,
  emptyEvents: false,
  analyticsCalledWith: [] as Array<string | null>,
  coHosted: [] as Array<{
    event_id: string;
    title: string;
    status: string;
    starts_at: string;
    ends_at: string | null;
    city: string;
    venue: string;
    poster_url: string;
    host: string;
    permissions: {
      analytics: boolean;
      attendees: boolean;
      checkin: boolean;
      finance: boolean;
      bookings: boolean;
      edit: boolean;
    };
    capacity: number;
    tickets_sold: number;
    checked_in: number;
    revenue_minor: number | null;
  }>,
  eventAnalytics: {
    event_id: 'evt-1',
    finance_hidden: false,
    event: {
      id: 'evt-1',
      title: 'Concert One',
      status: 'live',
      starts_at: '2026-12-22T18:00:00Z',
      ends_at: '2026-12-22T21:00:00Z',
      venue: 'Blue Room',
      city: 'Hyderabad',
      created_at: '2026-12-01T10:00:00Z',
    },
    revenue_minor: 200_000,
    refunded_minor: 0,
    refunded_count: 0,
    capacity: 100,
    sold: 40,
    checkins: 20,
    sell_through_pct: 40,
    conversion_pct: 80,
    abandonment_pct: 20,
    attendance_pct: 50,
    bookings_by_status: [],
    scans_by_result: [],
    tiers: [],
    sales_timeline: [{ date: '2026-12-10', value: 100_000 }],
    generated_at: '2026-12-10T10:00:00Z',
    add_to_cart: 10,
    orders: 8,
    seats: 40,
    avg_per_attendee_minor: 5_000,
    no_shows: null,
    event_ended: false,
    engagement: {
      tracked_since: '2026-12-01',
      views: 500,
      impressions: 1000,
      feed_views: 200,
      located_views: 400,
      local_views: 300,
      view_cvr_pct: 8,
      ctr_pct: 20,
      local_pct: 75,
    },
    order_split: {
      single: { orders: 4, revenue_minor: 80_000 },
      multiple: { orders: 4, revenue_minor: 120_000 },
    },
    booking_insights: {
      first_booking_at: '2026-12-02T10:00:00Z',
      last_booking_at: '2026-12-10T10:00:00Z',
      period_days: 8,
      late_window_hours: 72,
      late_seats: null,
      late_pct: null,
    },
    booking_window: [{ date: '2026-12-10', orders: 4, seats: 20 }],
    price_timeline: [],
    untracked_sales: [],
    feature_log: [],
    history_truncated: false,
    group_offers: { enabled: false, orders: 0, seats: 0, revenue_minor: 0, bands: [] },
    coupons: { orders: 0, pct_of_orders: null, discount_minor: 0 },
    audience: {
      attendees: 30,
      first_time: 20,
      repeat: 10,
      first_time_pct: 66.7,
      repeat_pct: 33.3,
      savers: 15,
      saved_then_booked: 5,
      interest_conversion_pct: 33.3,
      located_views: 400,
      local_pct: 75,
    },
    feedback: { count: 0, average: null, breakdown: [] },
  },
}));

vi.mock('@/lib/identity/scope', () => ({
  useScope: () => ({
    user: { id: 'user-1', full_name: 'Curatix Live', email: 'org@example.com' },
    isOrganizer: mockState.isOrganizer,
    hasOrganization: mockState.isOrganizer,
    ready: true,
    organizations: [],
    active: { kind: 'personal' },
    switchTo: vi.fn(),
  }),
}));

vi.mock('@/lib/organizer/active-organization', () => ({
  useActiveOrganization: () => ({
    organization: {
      id: 'org-1',
      name: 'Curatix Live',
      logo_url: '',
      verified_level: 'verified',
      payout_account_linked: true,
      created_at: '2026-12-01T00:00:00Z',
    },
    organizations: [],
    ready: true,
    needsChoice: false,
    hasNone: false,
    choose: vi.fn(),
  }),
}));

vi.mock('@/lib/organizer/attention', () => ({
  useAttention: () => ({ items: [], count: 0, highest: null, isPending: false }),
}));

vi.mock('@/lib/api/community', () => ({
  fetchCommunity: vi.fn().mockResolvedValue({
    organization: { follower_count: 14 },
    reviews: { average: 4.8, count: 5 },
  }),
}));

vi.mock('@/lib/organizer/queries', () => ({
  uniquePageRows: <T extends { id: string }>(pages?: { data: T[] }[]) =>
    pages?.flatMap((p) => p.data) ?? [],
  useCoHostedEvents: () => ({ data: mockState.coHosted, isPending: false, isError: false }),
  useOverview: () => ({
    data: {
      revenue_today_minor: 150_000,
      revenue_change_pct: 12,
      bookings_today: 5,
      bookings_change_pct: 25,
      tickets_sold_today: 12,
      tickets_change_pct: 20,
      events_upcoming: 2,
      refunds_today: 0,
      refunds_today_minor: 0,
      checkins_today: 4,
      conversion_pct: 75,
      conversion_change_pct: 5,
      generated_at: '2026-12-10T10:00:00Z',
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useOrganizerEarnings: () => ({
    data: {
      lifetime_revenue_minor: 950_000,
      lifetime_tickets: 95,
      lifetime_attendees: 60,
      avg_revenue_per_attendee_minor: 15_833,
      month_revenue_minor: 450_000,
      month_change_pct: 18,
      comparison_days: 10,
      generated_at: '2026-12-10T10:00:00Z',
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useEventRows: () => ({
    data: {
      pages: [
        {
          data:
            mockState.isOrganizer && !mockState.emptyEvents
              ? [
                  {
                    id: 'evt-1',
                    title: 'Concert One',
                    status: 'live',
                    venue: 'Blue Room',
                    city: 'Hyderabad',
                    starts_at: '2026-12-22T18:00:00Z',
                    ends_at: '2026-12-22T21:00:00Z',
                    poster_url: '',
                    organization_id: 'org-1',
                    organization_name: 'Curatix Live',
                    organization_verified_level: 'verified',
                    ticket_type_count: 2,
                    capacity: 100,
                    sold: 40,
                    revenue_minor: 200_000,
                    checkins: 20,
                    waitlist: 4,
                    from_price_minor: 5_000,
                    tickets_available: 60,
                    version: 1,
                    created_at: '2026-12-01T10:00:00Z',
                    moderation_note: '',
                    submitted_at: null,
                  },
                ]
              : [],
          meta: { next: null },
        },
      ],
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useOrganizerFunnel: () => ({
    data: {
      pages: [
        {
          data: [
            {
              id: 'evt-1',
              title: 'Concert One',
              status: 'live',
              starts_at: '2026-12-22T18:00:00Z',
              bookings_started: 10,
              bookings_paid: 8,
              conversion_pct: 80,
              capacity: 100,
              tickets_sold: 40,
              quota_fill_pct: 40,
              revenue_minor: 200_000,
              paying_attendees: 8,
              repeat_attendee_pct: 25,
            },
          ],
          meta: { next: null },
        },
      ],
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useOrganizerInsights: () => ({ data: [], isPending: false, isError: false }),
  useAudience: () => ({
    data: { customers: 20, repeat_customers: 6, repeat_pct: 30 },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useSettlements: () => ({
    data: {
      pages: [
        {
          data: [
            {
              id: 'set-1',
              event_id: 'evt-1',
              event_title: 'Concert One',
              status: 'pending',
              gross: 200_000,
              platform_fee: 8_000,
              refunds: 0,
              net: 192_000,
              releasable_at: '2026-12-25T10:00:00Z',
              payout_at: null,
              provider_ref: '',
              created_at: '2026-12-01T10:00:00Z',
            },
          ],
          meta: { next: null },
        },
      ],
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useEventSettlement: () => ({ data: null, isPending: false, isError: false }),
  useOrganizerRefundRequests: () => ({ data: { data: [] }, isPending: false, isError: false }),
  useEventAnalytics: (id: string | null) => {
    mockState.analyticsCalledWith.push(id);
    return {
      data: id ? mockState.eventAnalytics : undefined,
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    };
  },
  useOwnerEventTiers: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useTimeseries: () => ({
    data: {
      metric: 'tickets',
      days: 14,
      points: [
        { date: '2026-12-08', value: 10 },
        { date: '2026-12-09', value: 15 },
        { date: '2026-12-10', value: 15 },
      ],
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useBreakdown: () => ({ data: { by: 'revenue_by_city', items: [] }, isPending: false }),
  useCampaignOverview: () => ({ data: null, isPending: false }),
  useFeed: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

const { DashboardHome } = await import('./dashboard-home');

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function installMemoryStorage() {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  vi.stubGlobal('localStorage', storage);
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
}

describe('DashboardHome', () => {
  beforeEach(() => {
    installMemoryStorage();
    mockState.isOrganizer = true;
    mockState.emptyEvents = false;
    mockState.analyticsCalledWith = [];
    mockState.coHosted = [];
    mockState.eventAnalytics.finance_hidden = false;
  });

  it('renders all command centre widgets for an verified owner', () => {
    renderWithQuery(<DashboardHome />);

    expect(screen.getByText('Business Overview')).toBeTruthy();
    expect(screen.getByText('Business Insights')).toBeTruthy();
    expect(screen.getByText('Sales Performance')).toBeTruthy();
    expect(screen.getByText('Sales Funnel')).toBeTruthy();
    expect(screen.getByText('Ticket Type Performance')).toBeTruthy();
    expect(screen.getByText('Ticket Sales Velocity')).toBeTruthy();
    expect(screen.getByText('Event Performance')).toBeTruthy();
    expect(screen.getByText('Audience Insights')).toBeTruthy();
    expect(screen.getByText('Event Operations')).toBeTruthy();
    expect(screen.getByText('Attendance & Check-in')).toBeTruthy();
    expect(screen.getByText('Finance & Settlements')).toBeTruthy();
    expect(screen.getByText('Recent Activity')).toBeTruthy();
  });

  it('hides restricted finance widgets and values when co-host lacks finance permission', () => {
    mockState.isOrganizer = false;
    mockState.coHosted = [
      {
        event_id: 'evt-co',
        title: 'CoHosted Concert',
        status: 'live',
        starts_at: '2026-12-22T18:00:00Z',
        ends_at: null,
        city: 'Mumbai',
        venue: 'Jio Stage',
        poster_url: '',
        host: 'Host Org',
        permissions: {
          analytics: true,
          attendees: true,
          checkin: true,
          finance: false,
          bookings: false,
          edit: false,
        },
        capacity: 100,
        tickets_sold: 25,
        checked_in: 10,
        revenue_minor: null,
      },
    ];

    renderWithQuery(<DashboardHome />);

    expect(screen.queryByText('Finance & Settlements')).toBeNull();
    expect(screen.getAllByText('Restricted').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('radio', { name: 'Revenue' })).toBeNull();
  });

  it('allows customising widget visibility via drawer and persists in localStorage', () => {
    renderWithQuery(<DashboardHome />);

    fireEvent.click(screen.getByRole('button', { name: /Customise/i }));
    const toggle = screen.getByRole('switch', { name: 'Toggle Recent Activity' });
    fireEvent.click(toggle);

    expect(window.localStorage.getItem('curatix.dashboard.layout.v1:user-1:org-1')).toContain(
      'recent_activity',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('heading', { name: 'Recent Activity' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Customise/i }));
    fireEvent.click(screen.getByRole('button', { name: /Restore default/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('heading', { name: 'Recent Activity' })).toBeTruthy();
  });

  it('handles New Organiser with zero events cleanly without crashing or fabricating values', () => {
    mockState.emptyEvents = true;
    renderWithQuery(<DashboardHome />);

    expect(screen.getByText('No events to compare')).toBeTruthy();
    expect(screen.getByText('No upcoming published events')).toBeTruthy();
    expect(screen.getByText('No ticket inventory has been configured yet.')).toBeTruthy();
  });

  it('blocks analytics requests and shows permission notice when co-host lacks analytics access', () => {
    mockState.isOrganizer = false;
    mockState.coHosted = [
      {
        event_id: 'evt-checkin-only',
        title: 'Gate Only Concert',
        status: 'live',
        starts_at: '2026-12-22T18:00:00Z',
        ends_at: null,
        city: 'Delhi',
        venue: 'Stadium Gate',
        poster_url: '',
        host: 'Host Org',
        permissions: {
          analytics: false,
          attendees: true,
          checkin: true,
          finance: false,
          bookings: false,
          edit: false,
        },
        capacity: 100,
        tickets_sold: 25,
        checked_in: 10,
        revenue_minor: null,
      },
    ];

    renderWithQuery(<DashboardHome />);
    // Attendance & Check-in works for gate staff
    expect(screen.getByText('Attendance & Check-in')).toBeTruthy();
    // Selecting the co-hosted event must NOT fetch /events/{id}/analytics when analytics=false
    fireEvent.click(screen.getByRole('combobox', { name: /Scope/i }));
    fireEvent.click(screen.getByRole('option', { name: 'Gate Only Concert' }));
    expect(mockState.analyticsCalledWith.every((id) => id === null)).toBe(true);
    expect(
      screen.getAllByText(/requires organisation owner access or the Analytics co-host permission/i)
        .length,
    ).toBeGreaterThanOrEqual(1);
  });
});
