import type { TicketTier } from '@/lib/api/types';

export type ScheduleRow = {
  key: string;
  label: string;
  price: number;
  /** "Until 18 Dec, 1:00 am", "First 50 tickets", or null when nothing bounds it. */
  note: string | null;
  state: 'current' | 'upcoming';
  /** The regular (face) price row, which closes the schedule. */
  regular: boolean;
};

/**
 * The price ladder of one tier, in the order a buyer will meet it: each sale
 * phase (early bird …) and then the regular price.
 *
 * Built only from fields the server sends. A phase that is already over is left
 * out — it is no longer a price anyone can pay — and the row that is live right
 * now is marked `current`: the live phase, or the regular price once every phase
 * has ended. Nothing is shown for a tier with no phases, because a ladder with
 * one rung is just the price already on the row.
 */
export function pricingSchedule(
  tier: TicketTier,
  formatEnd: (iso: string) => string,
  now: number | null,
): ScheduleRow[] {
  const phases = [...(tier.phases ?? [])]
    .filter((phase) => phase.price < tier.price)
    .sort((a, b) => a.position - b.position);
  if (phases.length === 0) return [];

  const liveName = tier.current_phase?.name ?? null;
  const rows: ScheduleRow[] = [];
  for (const phase of phases) {
    const over =
      phase.name !== liveName && phase.ends_at !== null && now !== null
        ? new Date(phase.ends_at).getTime() <= now
        : false;
    if (over) continue;
    const note = phase.ends_at
      ? `Until ${formatEnd(phase.ends_at)}`
      : phase.quantity !== null
        ? `First ${phase.quantity} tickets`
        : null;
    rows.push({
      key: phase.id,
      label: phase.name,
      price: phase.price,
      note,
      state: phase.name === liveName ? 'current' : 'upcoming',
      regular: false,
    });
  }
  rows.push({
    key: 'regular',
    label: 'Regular price',
    price: tier.price,
    note: null,
    state:
      liveName === null && !rows.some((row) => row.state === 'current') ? 'current' : 'upcoming',
    regular: true,
  });
  // Only the regular price left (every discounted phase has ended): a ladder with
  // one rung just repeats the price already on the row, so there is nothing to show.
  return rows.length > 1 ? rows : [];
}
