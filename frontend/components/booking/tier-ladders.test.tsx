import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TicketTier } from '@/lib/api/types';
import { GroupLadder, PricingSchedule } from './tier-picker';

const tier = (extra: Partial<TicketTier>): TicketTier =>
  ({
    id: 't1',
    name: 'General',
    price: 1000,
    effective_price: 1000,
    current_phase: null,
    next_price: null,
    phases: [],
    group_bands: [],
    ...extra,
  }) as unknown as TicketTier;

const BANDS = [
  { min_quantity: 4, price_minor: 900 },
  { min_quantity: 6, price_minor: 800 },
  { min_quantity: 8, price_minor: 700 },
];

describe('GroupLadder', () => {
  it('renders nothing for a tier without group prices', () => {
    const { container } = render(<GroupLadder tier={tier({})} quantity={3} />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    [1, null],
    [3, null],
    [4, 'Group of 4'],
    [5, 'Group of 4'],
    [6, 'Group of 6'],
    [7, 'Group of 6'],
    [8, 'Group of 8'],
    [12, 'Group of 8'],
  ])('marks the group reached by %i tickets as current', (quantity, expected) => {
    render(<GroupLadder tier={tier({ group_bands: BANDS })} quantity={quantity} />);
    const list = screen.getByRole('list', { name: /group pricing/i });
    const current = list.querySelector('[aria-current="true"]');
    if (expected === null) expect(current).toBeNull();
    else expect(current).toHaveTextContent(expected);
  });

  it('says which order sizes each group covers', () => {
    render(<GroupLadder tier={tier({ group_bands: BANDS })} quantity={1} />);
    expect(screen.getByText('4–5 tickets')).toBeInTheDocument();
    expect(screen.getByText('6–7 tickets')).toBeInTheDocument();
    expect(screen.getByText('8 or more tickets')).toBeInTheDocument();
  });

  it('leaves out a group price that does not beat a live early-bird price', () => {
    const t = tier({
      group_bands: BANDS,
      effective_price: 750,
      current_phase: { name: 'Early bird', ends_at: null, remaining: null },
    });
    render(<GroupLadder tier={t} quantity={5} />);
    const list = screen.getByRole('list', { name: /group pricing/i });
    expect(within(list).queryByText('Group of 4')).toBeNull();
    expect(within(list).queryByText('Group of 6')).toBeNull();
    expect(within(list).getByText('Group of 8')).toBeInTheDocument();
    expect(list.querySelector('[aria-current="true"]')).toBeNull();
  });
});

describe('PricingSchedule', () => {
  it('renders nothing when the tier has no discounted phase', () => {
    const { container } = render(<PricingSchedule tier={tier({})} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the live phase, marked current, above the regular price', () => {
    const t = tier({
      effective_price: 800,
      current_phase: { name: 'Early bird', ends_at: '2099-01-01T00:00:00Z', remaining: null },
      phases: [
        {
          id: 'p1',
          name: 'Early bird',
          price: 800,
          ends_at: '2099-01-01T00:00:00Z',
          quantity: null,
          position: 0,
        },
      ],
    });
    render(<PricingSchedule tier={t} />);
    const list = screen.getByRole('list', { name: /pricing schedule/i });
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Early bird');
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[0]).toHaveTextContent('Current');
    expect(rows[1]).toHaveTextContent('Regular price');
    expect(rows[1]).not.toHaveAttribute('aria-current');
  });
});
