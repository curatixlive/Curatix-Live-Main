import { describe, expect, it } from 'vitest';
import type { EventSlot } from '@/lib/api/event-content';
import {
  computeBuyerAccessSummary,
  groupAttendeeCapacity,
  groupBookingCapacity,
  groupGrossPotentialMinor,
  groupOptionAttendeeCapacity,
  groupOptionIssues,
  newGroupOption,
} from './tickets';
import { newTier, priceSummary, toTierInput, validate } from './model';

const SLOTS: EventSlot[] = [
  {
    id: 'slot-1',
    label: 'Workshop',
    starts_at: '2026-12-12T10:00:00Z',
    ends_at: '2026-12-12T12:00:00Z',
    event_date: '2026-12-12',
    position: 0,
    is_active: true,
  },
  {
    id: 'slot-2',
    label: 'Live Music',
    starts_at: '2026-12-12T17:00:00Z',
    ends_at: '2026-12-12T20:00:00Z',
    event_date: '2026-12-12',
    position: 1,
    is_active: true,
  },
  {
    id: 'slot-3',
    label: 'Networking',
    starts_at: '2026-12-14T13:00:00Z',
    ends_at: '2026-12-14T15:00:00Z',
    event_date: '2026-12-14',
    position: 2,
    is_active: true,
  },
];

describe('Group Pass calculations & ticket helpers', () => {
  it('computes Group Pass attendee capacity, booking capacity, and gross potential accurately', () => {
    const opt1 = { ...newGroupOption(0), people: '2', price: '199', quantity: '50' };
    const opt2 = { ...newGroupOption(1), people: '3', price: '299', quantity: '30' };
    expect(groupOptionAttendeeCapacity(opt1)).toBe(100);
    expect(groupOptionAttendeeCapacity(opt2)).toBe(90);
    expect(groupBookingCapacity([opt1, opt2])).toBe(80);
    expect(groupAttendeeCapacity([opt1, opt2])).toBe(190);
    // 50 * 199 + 30 * 299 = 9950 + 8970 = 18920 rupees (1_892_000 paise)
    expect(groupGrossPotentialMinor([opt1, opt2])).toBe(1_892_000);

    const gpTier = {
      ...newTier(0),
      name: 'Group Pass',
      ticketKind: 'group_pass' as const,
      groupOptions: [opt1, opt2],
    };
    const summary = priceSummary([gpTier]);
    expect(summary.capacity).toBe(190);
    expect(summary.potentialMinor).toBe(1_892_000);
    expect(summary.lowestMinor).toBe(19_900);
    expect(summary.highestMinor).toBe(29_900);

    const payload = toTierInput(gpTier, 0);
    expect(payload.ticket_kind).toBe('group_pass');
    expect(payload.quantity).toBe(190);
    expect(payload.price).toBe(19_900);
    expect(payload.group_options).toHaveLength(2);
  });

  it('validates Free Entry zero price and order bounds', () => {
    const base = {
      ...newTier(0),
      name: 'Free RSVP',
      ticketKind: 'free_entry' as const,
      price: '100',
      quantity: '50',
      minPerOrder: '5',
      maxPerOrder: '3',
    };
    const issues = validate(
      {
        eventId: null,
        version: 1,
        organizationId: 'org-1',
        title: 'Show',
        description: '',
        venue: 'Hall',
        city: 'Hyd',
        address: '',
        state: '',
        inviteOnly: false,
        waitlistWhatsapp: false,
        accessCode: '',
        postalCode: '',
        category: '',
        customCategoryId: '',
        customCategoryLabel: '',
        pendingSlots: [],
        pendingTimeline: [],
        pendingFaqs: [],
        pendingQuestions: [],
        crewIds: [],
        placeId: '',
        latitude: null,
        longitude: null,
        startsAt: '2099-01-01T10:00',
        endsAt: '',
        schedule: {
          durationType: 'one_day',
          recurrenceMode: 'specific',
          sessionMode: 'single',
          arrangementMode: 'repeat',
          selectedDates: [],
          rangeStart: '',
          rangeEnd: '',
        },
        posterUrl: '',
        shortDescription: '',
        durationMinutes: '',
        language: '',
        ageRestriction: '',
        accessibilityNotes: '',
        policies: [],
        highlightsIncluded: [],
        highlightsExcluded: [],
        guidelines: [],
        eventType: '',
        tags: [],
        seoTitle: '',
        seoDescription: '',
        tiers: [base],
        pendingCoupons: [],
      },
      new Date('2026-12-09T00:00:00Z'),
    );
    expect(issues.some((i) => i.message.includes('Free Entry'))).toBe(true);
    expect(issues.some((i) => i.message.includes('minimum per order'))).toBe(true);
    expect(groupOptionIssues('Group Pass', []).length).toBeGreaterThan(0);
  });

  it('computes Buyer Access Summary dynamically across all 3 scopes', () => {
    const dates = ['2026-12-12', '2026-12-14'];
    expect(
      computeBuyerAccessSummary(
        { accessScope: 'all_dates', selectedDates: [], selectedSlotIds: [] },
        dates,
        SLOTS,
      ),
    ).toMatchObject({ validDates: 2, includedSessions: 3 });

    expect(
      computeBuyerAccessSummary(
        { accessScope: 'selected_dates', selectedDates: ['2026-12-12'], selectedSlotIds: [] },
        dates,
        SLOTS,
      ),
    ).toMatchObject({ validDates: 1, includedSessions: 2 });

    expect(
      computeBuyerAccessSummary(
        {
          accessScope: 'selected_sessions',
          selectedDates: ['2026-12-12'],
          selectedSlotIds: ['slot-1', 'slot-3'],
        },
        dates,
        SLOTS,
      ),
    ).toMatchObject({ validDates: 2, includedSessions: 2 });
  });
});
