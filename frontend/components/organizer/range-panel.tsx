'use client';

import * as React from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { SeriesMetric } from '@/lib/api/organizer';
import {
  addDays,
  addMonths,
  istToday,
  monthGrid,
  monthLabel,
  nextSelection,
  rangeLabel,
  type RangeSelection,
} from '@/lib/discovery/calendar';
import { formatMoney } from '@/lib/discovery/format';
import {
  MONTHLY_VIEW_MIN_DAYS,
  defaultFilter,
  eventsOnDay,
  filterMonth,
  groupByMonth,
  monthRange,
  toggleId,
  type DashboardFilter,
} from '@/lib/organizer/dashboard-filter';
import { useEventRows, useOrganizerEventDays, useOrganizerSummary } from '@/lib/organizer/queries';
import { cn } from '@/lib/utils/cn';
import { TrendLine } from './charts';
import { ErrorState, Skeleton } from './primitives';

/**
 * The dashboard's filtered view: pick events, a month or a span of days, and
 * every figure below follows.
 *
 * ── ONE REQUEST, NOT FOUR ─────────────────────────────────────────────────
 *
 * `GET /organizer/summary` returns the totals AND all three daily series for
 * the filter, so changing a filter is a single round trip and switching the
 * chart between revenue, bookings and tickets asks for nothing.
 *
 * ── WHAT THE GREEN DOTS MEAN ──────────────────────────────────────────────
 *
 * A day with a dot has an event ON it (it starts, runs through, or ends there).
 * That is deliberately not "a day with sales": tickets are mostly sold BEFORE
 * the event, so the sales are in the chart and the dots are the calendar of
 * what was or is being held.
 *
 * ── "ALL EVENTS" IS NOT THE SAME AS "NONE" ────────────────────────────────
 *
 * `eventIds === null` is every event. Unticking the last one leaves an empty
 * selection that shows zeros, never silently widening back to everything.
 */

const METRICS: { key: SeriesMetric; label: string; money: boolean }[] = [
  { key: 'revenue', label: 'Revenue', money: true },
  { key: 'bookings', label: 'Bookings', money: false },
  { key: 'tickets', label: 'Tickets', money: false },
];

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function RangePanel() {
  const today = React.useMemo(() => istToday(), []);
  const [filter, setFilter] = React.useState<DashboardFilter>(() => defaultFilter(today));
  const [metric, setMetric] = React.useState<SeriesMetric>('revenue');

  const summary = useOrganizerSummary(filter.from, filter.to, filter.eventIds);
  const events = useEventRows({});
  const eventList = React.useMemo(
    () => (events.data?.pages ?? []).flatMap((page) => page.data),
    [events.data],
  );

  const active = METRICS.find((entry) => entry.key === metric) ?? METRICS[0];
  const format = React.useCallback(
    (value: number) => (active.money ? formatMoney(value) : String(value)),
    [active.money],
  );
  const totals = summary.data?.totals;
  const points = summary.data?.series[metric] ?? [];
  const month = filterMonth(filter, today);
  const showMonths = (summary.data?.days ?? 0) >= MONTHLY_VIEW_MIN_DAYS;

  const setRange = (from: string, to: string) => setFilter((f) => ({ ...f, from, to }));
  const stepMonth = (delta: number) => {
    const base = month ? `${month}-01` : filter.to;
    const range = monthRange(addMonths(`${base.slice(0, 7)}-01`, delta), today);
    setRange(range.from, range.to);
  };

  return (
    <section
      aria-labelledby="range-heading"
      className="flex flex-col gap-block rounded-xl border border-border bg-surface p-card shadow-sm lg:p-card-lg"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="range-heading" className="text-body font-semibold text-foreground">
          Performance
        </h2>
        <MetricSwitch value={metric} onChange={setMetric} />
      </header>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <EventPicker
          events={eventList.map((e) => ({ id: e.id, title: e.title }))}
          selected={filter.eventIds}
          hasMore={Boolean(events.hasNextPage)}
          loadMore={() => void events.fetchNextPage()}
          onToggle={(id) =>
            setFilter((f) => ({
              ...f,
              eventIds: toggleId(
                f.eventIds,
                id,
                eventList.map((e) => e.id),
              ),
            }))
          }
          onAll={() => setFilter((f) => ({ ...f, eventIds: null }))}
        />

        <div className="flex items-center rounded-full border border-border bg-surface">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => stepMonth(-1)}
            className="rounded-full p-2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <span className="min-w-[8.5rem] text-center text-label text-foreground">
            {month ? monthLabel(`${month}-01`) : 'Custom range'}
          </span>
          <button
            type="button"
            aria-label="Next month"
            disabled={month !== null && month >= today.slice(0, 7)}
            onClick={() => stepMonth(1)}
            className="rounded-full p-2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>

        <RangePicker
          from={filter.from}
          to={filter.to}
          today={today}
          onApply={setRange}
          onOnlyEventsOn={(ids) => setFilter((f) => ({ ...f, eventIds: ids }))}
        />

        <button
          type="button"
          onClick={() => setFilter(defaultFilter(today))}
          className="rounded-full px-3 py-2 text-label text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Reset
        </button>
      </div>

      {summary.isError ? (
        <ErrorState
          message="Could not load these numbers."
          onRetry={() => void summary.refetch()}
        />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Figure
              label="Total bookings"
              value={totals ? String(totals.bookings_total) : null}
              hint="Started, incl. abandoned"
            />
            <Figure
              label="Confirmed bookings"
              value={totals ? String(totals.bookings_confirmed) : null}
              hint={totals ? `${totals.tickets} tickets` : null}
            />
            <Figure
              label="Refunds"
              value={totals ? String(totals.refunds) : null}
              hint={totals && totals.refunds_minor > 0 ? formatMoney(totals.refunds_minor) : null}
            />
            <Figure
              label="Revenue"
              value={totals ? formatMoney(totals.revenue_minor) : null}
              hint={summary.data ? `${summary.data.days} days` : null}
            />
          </dl>

          {summary.isPending ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <TrendLine
              points={points}
              label={`${active.label}, ${rangeLabel(filter.from, filter.to) ?? ''}`}
              format={format}
            />
          )}

          {showMonths && summary.data ? (
            <table className="w-full text-left text-body-sm">
              <caption className="pb-2 text-left text-label text-muted-foreground">
                {active.label} by month
              </caption>
              <tbody>
                {groupByMonth(points).map((bucket) => (
                  <tr key={bucket.month} className="border-t border-border">
                    <th scope="row" className="py-2 font-normal text-foreground">
                      {monthLabel(`${bucket.month}-01`)}
                    </th>
                    <td className="py-2 text-right tabular-nums text-foreground">
                      {format(bucket.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      )}
    </section>
  );
}

function Figure({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | null;
  hint?: string | null;
}) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-3">
      <dt className="text-label text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-h4 tabular-nums leading-none text-foreground">
        {value === null ? <Skeleton className="h-6 w-16" /> : value}
      </dd>
      {hint ? <p className="mt-1 text-caption text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function MetricSwitch({
  value,
  onChange,
}: {
  value: SeriesMetric;
  onChange: (metric: SeriesMetric) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Measure" className="flex rounded-full bg-muted p-0.5">
      {METRICS.map((entry) => {
        const selected = entry.key === value;
        return (
          <button
            key={entry.key}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(entry.key)}
            className={cn(
              'rounded-full px-3 py-1.5 text-label transition-colors duration-fast motion-reduce:transition-none',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selected
                ? 'bg-surface text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {entry.label}
          </button>
        );
      })}
    </div>
  );
}

function EventPicker({
  events,
  selected,
  hasMore,
  loadMore,
  onToggle,
  onAll,
}: {
  events: { id: string; title: string }[];
  selected: string[] | null;
  hasMore: boolean;
  loadMore: () => void;
  onToggle: (id: string) => void;
  onAll: () => void;
}) {
  const label =
    selected === null
      ? 'All events'
      : selected.length === 0
        ? 'No events'
        : selected.length === 1
          ? (events.find((e) => e.id === selected[0])?.title ?? '1 event')
          : `${selected.length} events`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex max-w-[16rem] items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 text-label text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[20rem] p-0">
        <button
          type="button"
          onClick={onAll}
          className={cn(
            'w-full border-b border-border px-4 py-3 text-left text-label hover:bg-muted',
            selected === null ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          All events
        </button>
        <ul className="max-h-72 overflow-y-auto py-1">
          {events.map((event) => {
            const checked = selected === null || selected.includes(event.id);
            return (
              <li key={event.id}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-body-sm hover:bg-muted">
                  <Checkbox checked={checked} onCheckedChange={() => onToggle(event.id)} />
                  <span className="truncate">{event.title}</span>
                </label>
              </li>
            );
          })}
        </ul>
        {hasMore ? (
          <button
            type="button"
            onClick={loadMore}
            className="w-full border-t border-border px-4 py-3 text-left text-label text-primary hover:bg-muted"
          >
            Show more events
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function RangePicker({
  from,
  to,
  today,
  onApply,
  onOnlyEventsOn,
}: {
  from: string;
  to: string;
  today: string;
  onApply: (from: string, to: string) => void;
  onOnlyEventsOn: (ids: string[]) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState(`${to.slice(0, 7)}-01`);
  const [pending, setPending] = React.useState<RangeSelection>({ from, to });

  React.useEffect(() => {
    if (open) {
      setPending({ from, to });
      setView(`${to.slice(0, 7)}-01`);
    }
  }, [open, from, to]);

  const gridFrom = view;
  const gridTo = addDays(addMonths(view, 1), -1);
  const days = useOrganizerEventDays(gridFrom, gridTo);
  const marked = React.useMemo(
    () => new Map((days.data?.days ?? []).map((d) => [d.date, d.events] as const)),
    [days.data],
  );

  const complete = pending.from && (pending.to ?? pending.from);
  const lo = pending.from ?? '';
  const hi = pending.to ?? pending.from ?? '';
  const single = pending.from && (!pending.to || pending.to === pending.from) ? pending.from : null;
  const dayEvents = single ? (marked.get(single) ?? []) : [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 text-label text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
          {rangeLabel(from, to)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[19rem] p-3">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setView(addMonths(view, -1))}
            className="rounded-full p-1.5 hover:bg-muted"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <span className="text-label text-foreground">{monthLabel(view)}</span>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => setView(addMonths(view, 1))}
            className="rounded-full p-1.5 hover:bg-muted"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-y-1 text-center text-caption text-muted-foreground">
          {WEEKDAYS.map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-1">
          {monthGrid(view).map((cell, i) => {
            if (!cell.iso) return <span key={i} />;
            const iso = cell.iso;
            const titles = marked.get(iso) ?? [];
            const inside = Boolean(complete) && iso >= lo && iso <= hi;
            const future = iso > today;
            return (
              <button
                key={iso}
                type="button"
                disabled={future}
                title={titles.length ? titles.map((e) => e.title).join(', ') : undefined}
                aria-label={`${iso}${titles.length ? `, ${titles.length} event${titles.length > 1 ? 's' : ''}` : ''}`}
                aria-pressed={inside}
                onClick={() => setPending((p) => nextSelection(p, iso))}
                className={cn(
                  'relative mx-auto flex size-9 items-center justify-center rounded-full text-body-sm',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  inside
                    ? 'bg-foreground text-background'
                    : titles.length
                      ? 'bg-success/15 font-semibold hover:bg-success/25'
                      : 'hover:bg-muted',
                  future && 'opacity-30',
                )}
              >
                {cell.day}
                {titles.length ? (
                  <span
                    aria-hidden
                    className="absolute bottom-0.5 size-2 rounded-full bg-success ring-2 ring-elevated"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-caption text-muted-foreground">
          <span aria-hidden className="size-1.5 rounded-full bg-success" /> An event is on this day
        </p>
        {dayEvents.length ? (
          <button
            type="button"
            onClick={() => {
              onOnlyEventsOn(eventsOnDay(days.data?.days ?? [], single ?? ''));
              onApply(pending.from ?? from, pending.from ?? to);
              setOpen(false);
            }}
            className="mt-2 w-full rounded-lg bg-muted px-3 py-2 text-left text-label hover:bg-muted/70"
          >
            Only the {dayEvents.length === 1 ? 'event' : `${dayEvents.length} events`} on this day
          </button>
        ) : null}
        <button
          type="button"
          disabled={!pending.from}
          onClick={() => {
            if (!pending.from) return;
            onApply(pending.from, pending.to ?? pending.from);
            setOpen(false);
          }}
          className="mt-3 w-full rounded-full bg-foreground px-4 py-2 text-label text-background disabled:opacity-40"
        >
          Apply
        </button>
      </PopoverContent>
    </Popover>
  );
}
