import { describe, expect, it } from 'vitest';
import type { OwnerPerformer } from '@/lib/api/performers';
import {
  isPastDay,
  parseDayLocal,
  profileState,
  todayLocal,
  toPublicShape,
} from './studio';

/** The studio's derivation layer: profile state, the preview shape and day maths. */

const TODAY = '2026-07-29';
const FUTURE = '2026-12-25';
const PAST = '2026-01-15';

const act = (overrides: Partial<OwnerPerformer> = {}): OwnerPerformer => ({
  id: 'act-1',
  stage_name: 'The Quartet',
  performer_type: 'band',
  tagline: 'Four people, one tight set',
  bio: 'Weddings and college fests.',
  city: 'Hyderabad',
  travel_radius_km: 200,
  base_price_minor: 450000,
  genres: ['jazz'],
  languages: ['English'],
  occasions: ['wedding'],
  experience_years: 8,
  typical_set_minutes: 90,
  website_url: '',
  instagram_url: '',
  youtube_url: '',
  status: 'draft',
  is_featured: false,
  version: 3,
  submitted_at: null,
  moderated_at: null,
  moderation_note: '',
  organization_id: 'org-1',
  organization_name: 'Quartet Music LLP',
  verified_level: 'unverified',
  created_at: '2026-07-01T00:00:00Z',
  photos: [],
  ...overrides,
});

describe('isPastDay', () => {
  it('treats today as still upcoming and compares calendar dates', () => {
    expect(isPastDay(TODAY, TODAY)).toBe(false);
    expect(isPastDay(FUTURE, TODAY)).toBe(false);
    expect(isPastDay(PAST, TODAY)).toBe(true);
  });
});

describe('profileState', () => {
  it('gives a rejected act the operator note as its detail', () => {
    const state = profileState(act({ status: 'rejected', moderation_note: 'Photos are blurry.' }));
    expect(state.detail).toBe('Photos are blurry.');
    expect(state.action).toBeTruthy();
  });

  it('never leaves a rejected act with an empty explanation', () => {
    expect(profileState(act({ status: 'rejected', moderation_note: '' })).detail).not.toBe('');
  });

  it('asks for nothing while an act is in review', () => {
    expect(profileState(act({ status: 'pending_review' })).action).toBeNull();
    expect(profileState(act({ status: 'live' })).action).toBeNull();
  });
});

describe('toPublicShape', () => {
  it('carries every field the public card and profile read', () => {
    const shape = toPublicShape(
      act({
        photos: [{ id: 'p1', url: '/a.jpg', alt_text: 'On stage', caption: '', position: 1 }],
      }),
    );

    // The exact key set the marketplace components destructure. If the public
    // type grows a field, this fails here rather than rendering `undefined` on
    // the screen a performer uses to decide their profile is finished.
    for (const key of [
      'id',
      'stage_name',
      'performer_type',
      'tagline',
      'city',
      'travel_radius_km',
      'base_price_minor',
      'genres',
      'languages',
      'experience_years',
      'is_featured',
      'organization_id',
      'organization_name',
      'verified_level',
      'photo_url',
      'photo_alt',
      'bio',
      'occasions',
      'typical_set_minutes',
      'website_url',
      'instagram_url',
      'youtube_url',
      'created_at',
      'photos',
    ]) {
      expect(shape).toHaveProperty(key);
    }
  });

  it('derives the card image from the first photo', () => {
    const shape = toPublicShape(
      act({
        photos: [
          { id: 'p1', url: '/first.jpg', alt_text: 'First', caption: '', position: 1 },
          { id: 'p2', url: '/second.jpg', alt_text: 'Second', caption: '', position: 2 },
        ],
      }),
    );

    expect(shape.photo_url).toBe('/first.jpg');
    expect(shape.photo_alt).toBe('First');
  });

  it('survives an act with no photos at all — the state a draft starts in', () => {
    const shape = toPublicShape(act());
    expect(shape.photo_url).toBe('');
    expect(shape.photos).toEqual([]);
  });
});

describe('local calendar dates', () => {
  it('renders a plain date on the day it says, whatever the timezone', () => {
    // `new Date('2026-07-29')` is UTC midnight and displays as the 28th west
    // of UTC. Building from the parts pins it to the local calendar.
    const day = parseDayLocal('2026-07-29');
    expect(day.getFullYear()).toBe(2026);
    expect(day.getMonth()).toBe(6);
    expect(day.getDate()).toBe(29);
  });

  it('reads today off the local clock, not off a UTC conversion', () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    expect(todayLocal(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
  });
});
