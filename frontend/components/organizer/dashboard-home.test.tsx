import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const pt = (v: number) => ({ date: '2026-12-01', value: v });
const summary = (revenue: number, tickets: number) => ({
  data: {
    from: '2026-11-09',
    to: '2026-12-08',
    days: 30,
    totals: {
      revenue_minor: revenue,
      bookings_total: 5,
      bookings_confirmed: 4,
      tickets,
      refunds: 0,
      refunds_minor: 0,
    },
    series: { revenue: [pt(1)], bookings: [pt(1)], tickets: [pt(1)] },
  },
  isPending: false,
  isError: false,
  refetch: vi.fn(),
});
const event = {
  id: 'e1',
  title: 'Live Music Night',
  status: 'live',
  venue: 'Hall',
  city: 'Hyderabad',
  starts_at: '2099-01-01T10:00:00Z',
  poster_url: '',
  capacity: 100,
  sold: 50,
  revenue_minor: 500000,
  checkins: 25,
};
let calls = 0;

vi.mock('@/lib/auth/auth-provider', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/lib/organizer/attention', () => ({
  owedTotal: () => 0,
  useAttention: () => ({ items: [], isPending: false, isError: false, counts: {} }),
}));
vi.mock('./range-panel', () => ({ FilterBar: () => <div>filters</div>, daysBetween: () => 30 }));
vi.mock('./charts', () => ({ TrendLine: () => <div>chart</div> }));
vi.mock('@/lib/organizer/queries', () => ({
  // First call is the current window, second the previous one.
  useOrganizerSummary: () => (calls++ % 2 === 0 ? summary(120000, 10) : summary(100000, 0)),
  useEventRows: () => ({
    data: { pages: [{ data: [event] }] },
    isPending: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    refetch: vi.fn(),
  }),
  useOrganizerBookings: () => ({ data: { pages: [{ data: [] }] }, isPending: false, isError: false }),
  useSettlements: () => ({ data: { pages: [{ data: [] }] }, isPending: false, isError: false }),
}));

import { DashboardHome } from './dashboard-home';

describe('DashboardHome', () => {
  it('renders every panel of the design from real data', () => {
    render(<DashboardHome />);
    for (const name of [
      'Total Revenue',
      'Event Performance',
      'Action Centre',
      'Recent Bookings',
      'Operational Overview',
      'Financial Overview',
      'Business Insights',
    ]) {
      expect(screen.getByRole('heading', { name: new RegExp(name) }), name).toBeTruthy();
    }
    expect(screen.getAllByText('Live Music Night').length).toBeGreaterThan(1);
    expect(screen.getByText('50% sold')).toBeTruthy();
    expect(screen.getByText('50%', { selector: 'span' })).toBeTruthy(); // attendance donut
  });

  it('shows a delta only when the earlier period has data', () => {
    calls = 0;
    render(<DashboardHome />);
    // revenue 120000 vs 100000 = +20%; tickets 10 vs 0 = no baseline, never "+100%".
    expect(screen.getAllByText(/\+20%/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('No earlier period to compare').length).toBeGreaterThan(0);
  });
});
