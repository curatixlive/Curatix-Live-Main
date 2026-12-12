import { describe, expect, it } from 'vitest';
import type { TicketTier } from '@/lib/api/types';
import {
  parseSelection,
  serialiseSelection,
  setQuantity,
  toBookingItems,
  totalsFor,
} from './selection';

const groupTier = {
  id: 'gp',
  event_id: 'evt',
  slot_id: null,
  name: 'Group Pass',
  description: '',
  perks: [],
  position: 0,
  price: 45_000,
  effective_price: 45_000,
  current_phase: null,
  next_price: null,
  phases: [],
  quantity: 145,
  sold: 0,
  available: 145,
  sale_start: null,
  sale_end: null,
  max_per_order: 10,
  is_on_sale: true,
  version: 1,
  created_at: '2026-01-01T00:00:00Z',
  ticket_kind: 'group_pass',
  group_options: [
    { id: 'grp-a', people: 2, price_minor: 45_000, quantity: 35 },
    { id: 'grp-b', people: 5, price_minor: 100_000, quantity: 15 },
  ],
} as TicketTier;

describe('group pass selections', () => {
  it('round-trips the chosen pass through the URL', () => {
    const selection = setQuantity([], 'gp', 2, undefined, 'grp-b');
    const text = serialiseSelection(selection);
    expect(text).toBe('gp:2::grp-b');
    expect(parseSelection(text)).toEqual(selection);
  });

  it('keeps two passes of one tier as separate lines', () => {
    let selection = setQuantity([], 'gp', 1, undefined, 'grp-a');
    selection = setQuantity(selection, 'gp', 1, undefined, 'grp-b');
    expect(selection).toHaveLength(2);
  });

  it('prices by the chosen pass, not the tier face price', () => {
    const totals = totalsFor(setQuantity([], 'gp', 2, undefined, 'grp-b'), [groupTier]);
    expect(totals.total).toBe(200_000);
    expect(totals.ticketCount).toBe(10);
  });

  it('falls back to the first pass, as the server does', () => {
    const totals = totalsFor([{ tierId: 'gp', quantity: 1 }], [groupTier]);
    expect(totals.total).toBe(45_000);
  });

  it('sends the pass id with the booking item', () => {
    expect(toBookingItems(setQuantity([], 'gp', 1, undefined, 'grp-b'))).toEqual([
      { ticket_type_id: 'gp', quantity: 1, group_option_id: 'grp-b' },
    ]);
  });
});
