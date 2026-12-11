import { describe, expect, it } from 'vitest';
import { rangeCaption } from './range-caption';

describe('rangeCaption', () => {
  it('names both ends of an inclusive window', () => {
    expect(rangeCaption(5, '2026-12-05')).toBe('1 Dec – 5 Dec 2026');
    expect(rangeCaption(1, '2026-12-05')).toBe('5 Dec – 5 Dec 2026');
  });
  it('carries both years across a year boundary', () => {
    expect(rangeCaption(10, '2027-01-05')).toBe('27 Dec 2026 – 5 Jan 2027');
  });
  it('does not throw on a malformed end', () => {
    expect(rangeCaption(3, 'nope')).toBe('3 days to nope');
  });
});
