import { describe, expect, it } from 'vitest';
import { billingQuestions, bpsLabel, checkPayoutAmount, formatInr, rupeesToMinor } from './wallet';

describe('wallet helpers', () => {
  it('parses rupees to paise', () => {
    expect(rupeesToMinor('1,250.5')).toBe(125050);
    expect(rupeesToMinor('₹ 100')).toBe(10000);
    expect(rupeesToMinor('1.234')).toBeNull();
    expect(rupeesToMinor('abc')).toBeNull();
  });
  it('formats paise', () => {
    expect(formatInr(-150050)).toContain('1,500.50');
  });
  it('validates payout amounts', () => {
    expect(checkPayoutAmount('', 100000, 10000)).toEqual({ ok: false, reason: null });
    expect(checkPayoutAmount('50', 100000, 10000).ok).toBe(false);
    expect(checkPayoutAmount('5000', 100000, 10000).ok).toBe(false);
    expect(checkPayoutAmount('500', 100000, 10000)).toEqual({ ok: true, minor: 50000 });
    expect(checkPayoutAmount('500', -5, 10000).ok).toBe(false);
  });
  it('labels bps', () => {
    expect(bpsLabel(100)).toBe('1%');
    expect(bpsLabel(1800)).toBe('18%');
    expect(bpsLabel(150)).toBe('1.5%');
  });
  it('asks the GST questions in order', () => {
    expect(billingQuestions({ has_gst: false, gst_included: true }).details).toBe(false);
    expect(billingQuestions({ has_gst: true, gst_included: true }).onTop).toBe(false);
    expect(billingQuestions({ has_gst: true, gst_included: false }).onTop).toBe(true);
  });
});
