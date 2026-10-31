/** Pure helpers for the wallet and billing screens. Money is integer paise. */

export const formatInr = (minor: number): string =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);

/** "1,250.50" or "1250" -> paise, or null when it is not a clean amount. */
export function rupeesToMinor(text: string): number | null {
  const clean = text.replace(/[,\s₹]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export type PayoutCheck = { ok: true; minor: number } | { ok: false; reason: string | null };

/** Whether an amount may be quoted. A reason of null means "nothing typed yet". */
export function checkPayoutAmount(text: string, withdrawable: number, min: number): PayoutCheck {
  if (!text.trim()) return { ok: false, reason: null };
  const minor = rupeesToMinor(text);
  if (minor === null || minor <= 0) return { ok: false, reason: 'Enter an amount in rupees.' };
  if (minor < min) return { ok: false, reason: `The minimum payout is ${formatInr(min)}.` };
  if (minor > withdrawable)
    return { ok: false, reason: `You can withdraw up to ${formatInr(Math.max(withdrawable, 0))}.` };
  return { ok: true, minor };
}

/** Basis points as a percentage string: 100 -> "1%", 1800 -> "18%", 150 -> "1.5%". */
export const bpsLabel = (bps: number): string => `${Number((bps / 100).toFixed(2))}%`;

export const GST_RATES_BPS = [500, 1200, 1800, 2800] as const;

export const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
  'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka',
  'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
] as const;

/** Which questions the billing form asks, given the answers so far. */
export function billingQuestions(p: { has_gst: boolean; gst_included: boolean }) {
  return {
    details: p.has_gst,
    invoices: p.has_gst,
    included: p.has_gst,
    onTop: p.has_gst && !p.gst_included,
  };
}
