import { describe, expect, it } from 'vitest';
import {
  discountPct,
  instantPayoutBreakdown,
  percentToBps,
  rupeesToMinor,
  whatsappCost,
} from './price';

describe('wallet price maths', () => {
  it('rounds the discount down', () => {
    expect(discountPct(100, 50)).toBe(50);
    expect(discountPct(300, 100)).toBe(66);
    expect(discountPct(100, 0)).toBe(100);
  });
  it('shows no discount when not cheaper or regular is zero', () => {
    expect(discountPct(100, 100)).toBe(0);
    expect(discountPct(100, 120)).toBe(0);
    expect(discountPct(0, 0)).toBe(0);
  });
  it('multiplies price by recipients', () => {
    expect(whatsappCost(50, 12)).toBe(600);
    expect(whatsappCost(50, -3)).toBe(0);
  });
  it('matches the worked example', () => {
    expect(instantPayoutBreakdown(100000, 50, 1800)).toEqual({ fee: 500, gst: 90, net: 99410 });
    expect(instantPayoutBreakdown(100000, 0, 1800)).toEqual({ fee: 0, gst: 0, net: 100000 });
  });
  it('parses inputs', () => {
    expect(rupeesToMinor('1.5')).toBe(150);
    expect(rupeesToMinor('')).toBeNull();
    expect(rupeesToMinor('-1')).toBeNull();
    expect(percentToBps('0.5', 10)).toBe(50);
    expect(percentToBps('11', 10)).toBeNull();
    expect(percentToBps('abc', 10)).toBeNull();
  });
});
