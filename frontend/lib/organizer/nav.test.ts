import { describe, expect, it } from 'vitest';
import { ORGANIZER_NAV_GROUPS, ORGANIZER_SECTIONS, organizerPageTitle } from './nav';
import { STEPS } from './wizard/model';

const WORDS = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
];

describe('organizer nav', () => {
  it('promises the number of wizard steps there actually are', () => {
    // The hint read "Six steps" against an eight-step wizard — the count from
    // before Search and Details were added. It shows in the sidebar AND in the
    // ⌘K palette, so both promised a shorter job than the form is.
    const create = ORGANIZER_SECTIONS.find((s) => s.href === '/dashboard/events/new');
    expect(create).toBeDefined();
    expect(create?.hint).toBe(`${WORDS[STEPS.length]} steps, saved as you type`);
  });

  it('has no duplicate destinations', () => {
    const hrefs = ORGANIZER_SECTIONS.map((s) => s.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});

describe('ORGANIZER_NAV_GROUPS', () => {
  it('keeps the five categories, their items and their order exactly', () => {
    expect(
      ORGANIZER_NAV_GROUPS.map((group) => [group.label, group.items.map((item) => item.label)]),
    ).toEqual([
      ['Event', ['Dashboard', 'All Events', 'Create Event', 'Community Page']],
      ['Business', ['Bookings', 'Customers', 'Promotions', 'Campaigns']],
      ['Operations', ['Crew', 'Team', 'Check-in']],
      ['Finance', ['Payouts', 'Refunds']],
      ['Insights', ['Analytics', 'Reviews', 'Activity']],
    ]);
  });

  it('points only at routes that already exist', () => {
    const known = new Set(ORGANIZER_SECTIONS.map((section) => section.href));
    for (const item of ORGANIZER_NAV_GROUPS.flatMap((group) => group.items)) {
      expect(known.has(item.href), item.href).toBe(true);
    }
  });
});

describe('organizerPageTitle', () => {
  it('names the page from the route', () => {
    expect(organizerPageTitle('/dashboard')).toBe('Dashboard');
    expect(organizerPageTitle('/dashboard/events')).toBe('All Events');
    expect(organizerPageTitle('/dashboard/events/new')).toBe('Create Event');
    expect(organizerPageTitle('/dashboard/bookings/abc')).toBe('Bookings');
    expect(organizerPageTitle('/dashboard/support')).toBe('Support');
  });
});
