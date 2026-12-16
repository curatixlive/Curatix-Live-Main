import { describe, expect, it } from 'vitest';
import type { TicketTier } from '@/lib/api/types';
import { pricingSchedule } from './pricing-schedule';

const base = { price: 3000, current_phase: null, phases: [] } as unknown as TicketTier;
const fmt = (iso: string) => iso.slice(0, 10);
const early = {
  id: 'p1',
  name: 'Early bird',
  price: 2000,
  ends_at: '2026-12-18T00:00:00Z',
  quantity: null,
  position: 0,
};
const second = { id: 'p2', name: 'Phase 2', price: 2500, ends_at: null, quantity: 40, position: 1 };

describe('pricingSchedule', () => {
  it('is empty for a tier with no discounted phase', () => {
    expect(pricingSchedule(base, fmt, 0)).toEqual([]);
  });

  it('lists the phases then the regular price, marking the live one', () => {
    const tier = {
      ...base,
      phases: [second, early],
      current_phase: { name: 'Early bird' },
    } as unknown as TicketTier;
    const rows = pricingSchedule(tier, fmt, Date.parse('2026-12-10'));
    expect(rows.map((r) => [r.label, r.price, r.state])).toEqual([
      ['Early bird', 2000, 'current'],
      ['Phase 2', 2500, 'upcoming'],
      ['Regular price', 3000, 'upcoming'],
    ]);
    expect(rows[0]!.note).toBe('Until 2026-12-18');
    expect(rows[1]!.note).toBe('First 40 tickets');
  });

  it('shows nothing once every discounted phase has ended', () => {
    const tier = { ...base, phases: [early] } as unknown as TicketTier;
    expect(pricingSchedule(tier, fmt, Date.parse('2026-12-30'))).toEqual([]);
  });

  it('keeps a later phase when an earlier one has ended', () => {
    const tier = { ...base, phases: [early, second] } as unknown as TicketTier;
    const rows = pricingSchedule(tier, fmt, Date.parse('2026-12-30'));
    expect(rows.map((r) => [r.label, r.state])).toEqual([
      ['Phase 2', 'upcoming'],
      // The server reports no live phase, so the regular price is what is charged.
      ['Regular price', 'current'],
    ]);
  });
});
