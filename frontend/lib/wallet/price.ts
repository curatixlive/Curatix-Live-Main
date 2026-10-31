/** Money maths for payouts and WhatsApp pricing. Paise and basis points throughout. */

/** "N% off", rounded DOWN so a discount is never overstated. 0 when not discounted. */
export function discountPct(regularMinor: number, currentMinor: number): number {
  if (!(regularMinor > 0) || currentMinor >= regularMinor) return 0;
  return Math.floor(((regularMinor - Math.max(currentMinor, 0)) / regularMinor) * 100);
}

export type WhatsappPrice = { regular_minor: number; current_minor: number; discount_pct: number };

/** Total for a send: the current price times the recipients. */
export function whatsappCost(currentMinor: number, recipients: number): number {
  return Math.max(0, Math.round(currentMinor)) * Math.max(0, Math.floor(recipients));
}

/** Instant-payout fee and GST. Rounds half up on each; the organiser gets the rest. */
export function instantPayoutBreakdown(amountMinor: number, feeBps: number, gstBps: number) {
  const fee = Math.floor((amountMinor * feeBps + 5000) / 10000);
  const gst = Math.floor((fee * gstBps + 5000) / 10000);
  return { fee, gst, net: amountMinor - fee - gst };
}

/** Rupees typed by a person to paise; null when not a non-negative number. */
export function rupeesToMinor(text: string): number | null {
  const n = Number(text);
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** Percent typed by a person to basis points; null when out of [0, maxPct]. */
export function percentToBps(text: string, maxPct: number): number | null {
  const n = Number(text);
  if (text.trim() === '' || !Number.isFinite(n) || n < 0 || n > maxPct) return null;
  return Math.round(n * 100);
}
