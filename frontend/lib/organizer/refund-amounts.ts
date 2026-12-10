/**
 * How much comes back for each way an organiser may approve a refund.
 *
 * A DISPLAY mirror of `backend/apps/booking/refund_amounts.py`, tested case for
 * case against it. The charge never reads this: the server recomputes the
 * amount from the booking when the approval lands, so a stale or tampered
 * number here can change what the panel shows and nothing else.
 *
 *   full     everything paid, less any donation (a donation is a gift)
 *   tickets  the ticket price only: the platform fee is kept, and so is the
 *            donation. No separate gateway fee is charged to the customer on
 *            this platform, so "fees" means the platform fee.
 *   partial  `full` less an amount the organiser keeps
 */
export type RefundMode = 'full' | 'tickets' | 'partial';

export type RefundBasis = {
  totalMinor: number;
  platformFeeMinor: number;
  donationMinor: number;
};

export function refundAmountFor(
  mode: RefundMode,
  basis: RefundBasis,
  deductionMinor = 0,
): number | null {
  const full = basis.totalMinor - basis.donationMinor;
  if (mode === 'full') return full;
  if (mode === 'tickets') {
    return Math.max(
      0,
      Math.min(full, basis.totalMinor - basis.platformFeeMinor - basis.donationMinor),
    );
  }
  if (!Number.isFinite(deductionMinor) || deductionMinor < 0 || deductionMinor >= full) return null;
  return full - deductionMinor;
}

/** Rupees as typed ("250", "250.5") to whole paise; null when it is not a number. */
export function rupeesToMinor(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  return Math.round(Number(trimmed) * 100);
}
