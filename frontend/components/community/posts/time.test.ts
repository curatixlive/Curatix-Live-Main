import { describe, expect, it } from 'vitest';
import { timeAgo } from './time';

const now = new Date('2026-12-24T12:00:00Z');

describe('timeAgo', () => {
  it('is empty for nothing and for garbage', () => {
    expect(timeAgo(null, now)).toBe('');
    expect(timeAgo('nope', now)).toBe('');
  });
  it('steps through seconds, minutes, hours and days', () => {
    expect(timeAgo('2026-12-24T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-12-24T11:45:00Z', now)).toBe('15m ago');
    expect(timeAgo('2026-12-24T07:00:00Z', now)).toBe('5h ago');
    expect(timeAgo('2026-12-21T12:00:00Z', now)).toBe('3d ago');
  });
  it('falls back to a date, with the year only when it is not this one', () => {
    expect(timeAgo('2026-11-02T12:00:00Z', now)).toMatch(/2 Nov/);
    expect(timeAgo('2025-11-02T12:00:00Z', now)).toMatch(/2025/);
  });
});
