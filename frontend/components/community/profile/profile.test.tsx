import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Community } from '@/lib/api/community';
import { CountUp, MotionProvider } from '@/lib/motion';
import { ProfileHeader } from './profile-header';
import { ProfileTabs } from './profile-tabs';
import { PastSection, ReviewsSection, UpcomingSection } from './sections';

vi.mock('@/lib/auth/auth-provider', () => ({
  useAuth: () => ({ user: null, status: 'anonymous' }),
}));
vi.mock('@/components/auth/auth-sheet', () => ({ AuthSheet: () => null }));
vi.mock('@/components/discovery/poster-card', () => ({
  PosterCard: ({ event }: { event: { title: string } }) => <div>{event.title}</div>,
}));
const pathname = vi.hoisted(() => ({ value: '/organiser/x-1' }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname.value }));

const org = (over: Partial<Community['organization']> = {}): Community['organization'] => ({
  id: 'o-1',
  name: 'Groove Collective',
  logo_url: '',
  cover_url: '',
  bio: '',
  verified_level: 'unverified',
  follower_count: 0,
  member_since: '2021-03-01T00:00:00Z',
  events_count: 0,
  completed_events_count: 0,
  slug: 'groove-collective',
  tagline: '',
  categories: [],
  city: '',
  website: '',
  facebook: '',
  established_year: null,
  socials: { instagram: '', youtube: '', x: '' },
  ...over,
});
const noReviews: Community['reviews'] = {
  count: 0,
  average: null,
  verified_count: 0,
  distribution: {},
  latest: [],
};

function header(o = org(), r = noReviews) {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ProfileHeader org={o} reviews={r} returnTo="/organiser/x" />
    </QueryClientProvider>,
  );
}

class FakeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
beforeAll(() => {
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => vi.restoreAllMocks());

describe('ProfileHeader', () => {
  it('shows only what is true for a brand-new organiser', () => {
    header();
    expect(
      screen.getByRole('heading', { level: 1, name: /Groove Collective/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('Organiser since')).toBeInTheDocument();
    expect(screen.getByText('2021')).toBeInTheDocument();
    expect(screen.queryByText(/Followers?$/)).toBeNull();
    expect(screen.queryByText(/Events? hosted/)).toBeNull();
    expect(screen.queryByText(/reviews?/)).toBeNull();
    expect(screen.queryByLabelText('Verified organiser')).toBeNull();
  });

  it('shows verified badge, counts, rating and verified-review count when backed', () => {
    header(org({ verified_level: 'verified', follower_count: 12, completed_events_count: 3 }), {
      count: 5,
      average: 4.5,
      verified_count: 4,
      distribution: { '5': 5 },
      latest: [],
    });
    expect(screen.getByLabelText('Verified organiser')).toBeInTheDocument();
    expect(screen.getByText('Events hosted')).toBeInTheDocument();
    expect(screen.getByText('Followers')).toBeInTheDocument();
    expect(screen.getByText('4.5')).toBeInTheDocument();
    expect(screen.getByText('5 reviews · 4 verified')).toBeInTheDocument();
  });
});

describe('ProfileTabs', () => {
  const tabs = [
    { id: 'overview', label: 'Overview', href: '/organiser/x-1' },
    { id: 'events', label: 'Events', href: '/organiser/x-1/events' },
    { id: 'reviews', label: 'Reviews', href: '/organiser/x-1/reviews' },
  ];
  it('marks the tab matching the URL and defaults to Overview', () => {
    pathname.value = '/organiser/x-1/events';
    const { unmount } = render(<ProfileTabs tabs={tabs} base="/organiser/x-1" />);
    expect(screen.getByRole('link', { name: 'Events' })).toHaveAttribute('aria-current', 'page');
    unmount();
    pathname.value = '/organiser/x-1';
    render(<ProfileTabs tabs={tabs} base="/organiser/x-1" />);
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  });
  it('has no Team, Posts or Videos tab', () => {
    render(<ProfileTabs tabs={tabs} base="/organiser/x-1" />);
    for (const name of [/team/i, /posts/i, /videos/i]) {
      expect(screen.queryByRole('link', { name })).toBeNull();
    }
  });
});

describe('sections', () => {
  it('are absent when nothing backs them', () => {
    const { container } = render(
      <MotionProvider>
        <UpcomingSection events={[]} />
        <PastSection events={[]} />
        <ReviewsSection reviews={noReviews} />
      </MotionProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('ReviewsSection shows the real numbers', () => {
    render(
      <MotionProvider>
        <ReviewsSection
          reviews={{
            count: 2,
            average: 4.5,
            verified_count: 1,
            distribution: { '5': 1, '4': 1 },
            latest: [
              {
                id: 'r1',
                rating: 5,
                body: 'Brilliant',
                verified_attendee: true,
                reviewer: 'Ria',
                event_title: 'Night',
                event_id: 'e1',
                created_at: '2025-01-01T00:00:00Z',
              },
            ],
          }}
        />
      </MotionProvider>,
    );
    expect(screen.getByText('4.5')).toBeInTheDocument();
    expect(screen.getByText(/2 reviews · 1 from verified attendees/)).toBeInTheDocument();
    expect(screen.getByText(/Brilliant/)).toBeInTheDocument();
    expect(screen.getByText(/Verified attendee/)).toBeInTheDocument();
  });
});

describe('useCountUp / CountUp', () => {
  it('shows the final value immediately and under reduced motion', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'),
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    }));
    render(
      <MotionProvider>
        <CountUp value={1234} />
      </MotionProvider>,
    );
    expect(screen.getByText('1,234')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
