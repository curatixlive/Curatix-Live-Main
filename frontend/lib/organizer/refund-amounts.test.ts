import { describe, expect, it } from 'vitest';
import { refundAmountFor, rupeesToMinor } from './refund-amounts';

// Mirrors backend/apps/booking/tests/test_refund_amounts.py.
const basis = { totalMinor: 102_500, platformFeeMinor: 1_000, donationMinor: 1_500 };

describe('refundAmountFor', () => {
  it('full returns everything but the donation', () => {
    expect(refundAmountFor('full', basis)).toBe(101_000);
  });
  it('tickets keeps the platform fee and the donation', () => {
    expect(refundAmountFor('tickets', basis)).toBe(100_000);
  });
  it('partial is full less what the organiser keeps', () => {
    expect(refundAmountFor('partial', basis, 25_000)).toBe(76_000);
  });
  it.each([-1, 101_000, 500_000, Number.NaN])('partial refuses %s', (kept) => {
    expect(refundAmountFor('partial', basis, kept)).toBeNull();
  });
});

describe('rupeesToMinor', () => {
  it('reads rupees and paise', () => {
    expect(rupeesToMinor('250')).toBe(25_000);
    expect(rupeesToMinor('250.5')).toBe(25_050);
    expect(rupeesToMinor(' 0.07 ')).toBe(7);
  });
  it('refuses anything that is not a plain amount', () => {
    for (const bad of ['', 'abc', '-5', '1,000', '1.234', '₹5'])
      expect(rupeesToMinor(bad)).toBeNull();
  });
});
