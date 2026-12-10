import { describe, expect, it } from 'vitest';
import type { TicketTier } from '@/lib/api/types';
import { attendeeDetailsFor, attendeeSlots, attendeesMissing } from './attendees';

const tier = (cfg: Partial<NonNullable<TicketTier['buyer_info_config']>> | null) =>
  ({
    id: 't1',
    name: 'Pass',
    buyer_info_config: cfg
      ? { per_person: false, require_name: false, require_phone: false, ...cfg }
      : undefined,
  }) as unknown as TicketTier;

describe('attendee details', () => {
  it('asks nothing when the tier requires nothing', () => {
    expect(attendeeSlots(tier(null), 3)).toBe(0);
    expect(attendeeSlots(tier({}), 3)).toBe(0);
  });
  it('asks one contact per order, or one per ticket', () => {
    expect(attendeeSlots(tier({ require_phone: true }), 3)).toBe(1);
    expect(attendeeSlots(tier({ require_name: true, per_person: true }), 3)).toBe(3);
  });
  it('reports missing until every required field is filled', () => {
    const t = tier({ require_phone: true });
    const lines = [{ tierId: 't1', quantity: 2 }];
    expect(attendeesMissing(lines, [t], {})).toBe(true);
    expect(attendeesMissing(lines, [t], { t1: [{ name: '', phone: ' ' }] })).toBe(true);
    expect(attendeesMissing(lines, [t], { t1: [{ name: '', phone: '98' }] })).toBe(false);
  });
  it('builds a trimmed array of exactly the people asked about', () => {
    const t = tier({ require_name: true, per_person: true });
    expect(
      attendeeDetailsFor(t, 2, {
        t1: [
          { name: ' A ', phone: '' },
          { name: 'B', phone: '' },
          { name: 'C', phone: '' },
        ],
      }),
    ).toEqual([
      { name: 'A', phone: '' },
      { name: 'B', phone: '' },
    ]);
  });
});
