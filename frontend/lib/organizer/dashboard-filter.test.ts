import { describe, expect, it } from 'vitest';
import {
  defaultFilter,
  eventsOnDay,
  filterMonth,
  groupByMonth,
  monthRange,
  toggleId,
} from './dashboard-filter';

describe('dashboard filter', () => {
  it('opens on all events for the last fourteen days', () => {
    expect(defaultFilter('2026-12-08')).toEqual({
      eventIds: null,
      from: '2026-11-25',
      to: '2026-12-08',
    });
  });

  it('a month ends at today when it is still running', () => {
    expect(monthRange('2026-12-01', '2026-12-08')).toEqual({
      from: '2026-12-01',
      to: '2026-12-08',
    });
    expect(monthRange('2026-02-10', '2026-12-08')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
  });

  it('recognises a whole-month window', () => {
    expect(filterMonth({ from: '2026-11-01', to: '2026-11-30' }, '2026-12-08')).toBe('2026-11');
    expect(filterMonth({ from: '2026-11-05', to: '2026-11-30' }, '2026-12-08')).toBeNull();
  });

  it('toggling from "all" removes one event', () => {
    expect(toggleId(null, 'b', ['a', 'b', 'c'])).toEqual(['a', 'c']);
  });

  it('choosing every event again goes back to all', () => {
    expect(toggleId(['a', 'c'], 'b', ['a', 'b', 'c'])).toBeNull();
  });

  it('emptying the selection stays empty and does not widen', () => {
    expect(toggleId(['a'], 'a', ['a', 'b'])).toEqual([]);
  });

  it('lists the events running on a day', () => {
    const days = [
      { date: '2026-12-10', events: [{ id: 'a', title: 'A' }] },
      { date: '2026-12-02', events: [{ id: 'b', title: 'B' }] },
      { date: '2026-12-20', events: [{ id: 'a', title: 'A' }] },
    ];
    expect(eventsOnDay(days, '2026-12-02')).toEqual(['b']);
    expect(eventsOnDay(days, '2026-12-03')).toEqual([]);
  });

  it('groups a long range into months', () => {
    const points = [
      { date: '2026-10-30', value: 1 },
      { date: '2026-11-01', value: 2 },
      { date: '2026-11-02', value: 3 },
      { date: '2026-12-01', value: 4 },
    ];
    expect(groupByMonth(points)).toEqual([
      { month: '2026-10', value: 1 },
      { month: '2026-11', value: 5 },
      { month: '2026-12', value: 4 },
    ]);
  });
});
