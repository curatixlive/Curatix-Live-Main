import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityAnalytics } from '@/lib/api/community-dashboard';
import { CommunityOrgProvider, type CommunityOrg } from '@/lib/community/dashboard-org';
import { AccessSection } from './access-section';
import { AnalyticsSection } from './analytics-section';
import { CompletenessCard } from './completeness-card';
import { ConfirmDialog } from './confirm-dialog';
import { EventsSection } from './events-section';

const api = vi.hoisted(() => ({
  fetchAnalytics: vi.fn(),
  fetchCompleteness: vi.fn(),
  fetchManagers: vi.fn(),
  grantManager: vi.fn(),
  revokeManager: vi.fn(),
  fetchFeaturedCandidates: vi.fn(),
  setFeaturedEvents: vi.fn(),
  fetchManagedOrganizations: vi.fn(),
}));
vi.mock('@/lib/api/community-dashboard', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/community-dashboard')>()),
  ...api,
}));

const owner: CommunityOrg = { id: 'o1', name: 'Dash Org', slug: '', isOwner: true };
const delegate: CommunityOrg = { ...owner, isOwner: false };

function mount(ui: React.ReactElement, org: CommunityOrg = owner) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CommunityOrgProvider value={org}>{ui}</CommunityOrgProvider>
    </QueryClientProvider>,
  );
}

const baseAnalytics: CommunityAnalytics = {
  range_days: 30,
  window_start: '2026-11-25',
  window_end: '2026-12-24',
  recorded_since: null,
  covers_full_window: false,
  estimated: { profile_visits: null, video_plays: null, series: [], note: 'Estimates.' },
  exact: {
    followers_total: 12,
    followers_gained: 0,
    posts_published: 3,
    likes_received: 0,
    comments_received: 0,
    reviews_received: 0,
  },
  unavailable: { post_views: 'Post views are not measured yet.' },
};

beforeEach(() => vi.clearAllMocks());

describe('analytics honesty', () => {
  it('shows "nothing recorded" and no figure at all when no day has been recorded', async () => {
    api.fetchAnalytics.mockResolvedValue(baseAnalytics);
    mount(<AnalyticsSection />);
    await screen.findByText(/Nothing has been recorded yet/);
    expect(screen.queryByText('Profile visits')).toBeNull();
    expect(screen.getByText('Post views are not measured yet.')).toBeTruthy();
    // Exact counts are real, including a real zero.
    expect(screen.getByText('12')).toBeTruthy();
  });

  it('names the tracking start and says earlier days are left out, not zero', async () => {
    api.fetchAnalytics.mockResolvedValue({
      ...baseAnalytics,
      recorded_since: '2026-12-20',
      estimated: {
        profile_visits: 6,
        video_plays: 0,
        note: 'Estimates.',
        series: [
          { date: '2026-12-20', profile_visits: 4, video_plays: 0 },
          { date: '2026-12-21', profile_visits: 0, video_plays: 0 },
          { date: '2026-12-22', profile_visits: 2, video_plays: 0 },
        ],
      },
    });
    mount(<AnalyticsSection />);
    await screen.findByText(/Recorded since 20 Dec/);
    expect(screen.getByText(/left out rather than counted as zero/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /6 in total/ })).toBeTruthy();
  });

  it('asks for the chosen range', async () => {
    api.fetchAnalytics.mockResolvedValue(baseAnalytics);
    mount(<AnalyticsSection />);
    await screen.findByText(/Nothing has been recorded yet/);
    fireEvent.click(screen.getByRole('radio', { name: '90 days' }));
    await waitFor(() => expect(api.fetchAnalytics).toHaveBeenLastCalledWith('o1', 90));
  });
});

describe('completeness', () => {
  it('draws a real progress bar and links only what is still to do', async () => {
    api.fetchCompleteness.mockResolvedValue({
      percent: 20,
      done: 2,
      total: 10,
      items: [
        { id: 'logo', label: 'Add a logo', done: true, section: 'profile' },
        { id: 'post', label: 'Publish your first post', done: false, section: 'posts' },
      ],
    });
    mount(<CompletenessCard />);
    const bar = await screen.findByRole('progressbar', { name: 'Profile strength' });
    expect(bar.getAttribute('aria-valuenow')).toBe('20');
    expect(screen.getByRole('link', { name: 'Publish your first post' }).getAttribute('href')).toBe(
      '/dashboard/community/posts',
    );
    expect(screen.queryByRole('link', { name: 'Add a logo' })).toBeNull();
  });
});

describe('delegation screen', () => {
  it('is closed to a community manager and asks the server nothing', () => {
    mount(<AccessSection />, delegate);
    expect(screen.getByText('Only the owner can change access')).toBeTruthy();
    expect(api.fetchManagers).not.toHaveBeenCalled();
  });

  it('lets the owner grant, then confirms before revoking', async () => {
    api.fetchManagers.mockResolvedValue({
      data: [
        {
          id: 'g1',
          name: 'Helen',
          email: 'h@example.com',
          granted_by: 'Olive',
          granted_at: '2026-12-01T00:00:00Z',
        },
      ],
    });
    api.grantManager.mockResolvedValue({ id: 'g2' });
    api.revokeManager.mockResolvedValue(undefined);
    mount(<AccessSection />);
    await screen.findByText('Helen');
    fireEvent.change(screen.getByLabelText(/Their Curatix account email/), {
      target: { value: 'new@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Give access' }));
    await waitFor(() => expect(api.grantManager).toHaveBeenCalledWith('o1', 'new@example.com'));

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(api.revokeManager).not.toHaveBeenCalled(); // a dialog comes first
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke access' }));
    await waitFor(() => expect(api.revokeManager.mock.calls[0]?.[0]).toBe('g1'));
  });
});

describe('featured events', () => {
  const row = (id: string, featured: boolean, position: number | null) => ({
    id,
    title: `Event ${id}`,
    slug: '',
    starts_at: '2026-12-30T10:00:00Z',
    is_featured: featured,
    position,
  });

  it('stops offering Feature once three are pinned', async () => {
    api.fetchFeaturedCandidates.mockResolvedValue({
      data: [row('a', true, 0), row('b', true, 1), row('c', true, 2), row('d', false, null)],
    });
    mount(<EventsSection />);
    await screen.findByText('Event d');
    const limit = screen.getByRole('button', { name: 'Limit reached' }) as HTMLButtonElement;
    expect(limit.disabled).toBe(true);
    expect(screen.getByText(/3 of 3 used/)).toBeTruthy();
  });

  it('sends the whole ordered set when one is unpinned', async () => {
    api.fetchFeaturedCandidates.mockResolvedValue({
      data: [row('a', true, 0), row('b', true, 1), row('c', false, null)],
    });
    api.setFeaturedEvents.mockResolvedValue({ event_ids: ['b'] });
    mount(<EventsSection />);
    await screen.findByText('Event a');
    fireEvent.click(screen.getAllByRole('button', { name: 'Unfeature' })[0]!);
    await waitFor(() => expect(api.setFeaturedEvents).toHaveBeenCalledWith('o1', ['b']));
  });
});

describe('ConfirmDialog', () => {
  it('puts the safe action first and only confirms on the explicit button', () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Delete?"
        description="Gone."
        confirmLabel="Delete it"
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete it' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
