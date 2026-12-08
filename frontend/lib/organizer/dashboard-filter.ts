import { addDays, daysInMonth, istToday } from '@/lib/discovery/calendar';
import type { EventDay, SeriesPoint } from '@/lib/api/organizer';

/**
 * What the dashboard is currently asking about.
 *
 * `eventIds === null` is "all events" — the default. An EMPTY array is a real
 * state ("none chosen") and is kept distinct, because a selection a person just
 * emptied must not quietly widen to every event.
 *
 * Pure and separate from the component: its failure cases are month edges and
 * ranges, not rendering.
 */
export type DashboardFilter = {
  eventIds: string[] | null;
  from: string;
  to: string;
};

/** Two weeks to date: the window the dashboard has always opened on. */
export const DEFAULT_WINDOW_DAYS = 14;

export function defaultFilter(today: string = istToday()): DashboardFilter {
  return { eventIds: null, from: addDays(today, -(DEFAULT_WINDOW_DAYS - 1)), to: today };
}

/** The whole of the month containing `iso`, ending no later than today. */
export function monthRange(iso: string, today: string = istToday()): { from: string; to: string } {
  const month = iso.slice(0, 7);
  const from = `${month}-01`;
  const last = `${month}-${String(daysInMonth(iso)).padStart(2, '0')}`;
  return { from, to: last > today ? today : last };
}

/** Is the filter exactly one whole month (so the month control can show it)? */
export function filterMonth(filter: Pick<DashboardFilter, 'from' | 'to'>, today = istToday()) {
  const range = monthRange(filter.from, today);
  return range.from === filter.from && range.to === filter.to ? filter.from.slice(0, 7) : null;
}

export function toggleId(ids: string[] | null, id: string, allIds: string[]): string[] | null {
  const current = ids ?? allIds;
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
  // Choosing every event is the same question as choosing none of the filters.
  return next.length === allIds.length && allIds.every((x) => next.includes(x)) ? null : next;
}

/** A tap on a green day: select exactly the events running that day. */
export function eventsOnDay(days: EventDay[], date: string): string[] {
  return days.find((day) => day.date === date)?.events.map((event) => event.id) ?? [];
}

export type MonthBucket = { month: string; value: number };

/**
 * Daily points grouped into calendar months — for a long range (one event
 * selling across three months), where fourteen-odd bars hide the story that a
 * month is the unit people think in.
 */
export function groupByMonth(points: SeriesPoint[]): MonthBucket[] {
  const buckets = new Map<string, number>();
  for (const point of points) {
    const month = point.date.slice(0, 7);
    buckets.set(month, (buckets.get(month) ?? 0) + point.value);
  }
  return [...buckets].map(([month, value]) => ({ month, value }));
}

/** Past this many days a by-month breakdown is shown beside the daily chart. */
export const MONTHLY_VIEW_MIN_DAYS = 45;
