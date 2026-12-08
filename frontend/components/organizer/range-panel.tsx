'use client';

import * as React from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  addDays,
  addMonths,
  monthGrid,
  monthLabel,
  nextSelection,
  rangeLabel,
  type RangeSelection,
} from '@/lib/discovery/calendar';
import {
  eventsOnDay,
  filterMonth,
  monthRange,
  toggleId,
  type DashboardFilter,
} from '@/lib/organizer/dashboard-filter';
import { useEventRows, useOrganizerEventDays } from '@/lib/organizer/queries';
import { cn } from '@/lib/utils/cn';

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

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const PRESETS = [7, 14, 30, 90] as const;

/** Inclusive number of days between two ISO dates. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}

/**
 * The dashboard's filter bar: 7D/14D/30D/90D presets, the event picker, a month
 * stepper and a calendar for a custom span. It is CONTROLLED — the dashboard
 * owns the filter so every panel below follows the same selection.
 */
export function FilterBar({
  filter,
  onChange,
  today,
}: {
  filter: DashboardFilter;
  onChange: (next: DashboardFilter) => void;
  today: string;
}) {
  const events = useEventRows({});
  const eventList = React.useMemo(
    () => (events.data?.pages ?? []).flatMap((page) => page.data),
    [events.data],
  );
  const month = filterMonth(filter, today);
  const setRange = (from: string, to: string) => onChange({ ...filter, from, to });
  const stepMonth = (delta: number) => {
    const base = month ? `${month}-01` : filter.to;
    const range = monthRange(addMonths(`${base.slice(0, 7)}-01`, delta), today);
    setRange(range.from, range.to);
  };

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
      <div role="radiogroup" aria-label="Date range" className="flex rounded-full border border-border bg-surface p-0.5">
        {PRESETS.map((n) => {
          const selected = filter.to === today && filter.from === addDays(today, -(n - 1));
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setRange(addDays(today, -(n - 1)), today)}
              className={cn(
                'rounded-full px-3 py-1.5 text-label transition-colors duration-fast motion-reduce:transition-none',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected ? 'bg-primary-subtle text-primary' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {n}D
            </button>
          );
        })}
      </div>

      <EventPicker
        events={eventList.map((e) => ({ id: e.id, title: e.title }))}
        selected={filter.eventIds}
        hasMore={Boolean(events.hasNextPage)}
        loadMore={() => void events.fetchNextPage()}
        onToggle={(id) =>
          onChange({
            ...filter,
            eventIds: toggleId(
              filter.eventIds,
              id,
              eventList.map((e) => e.id),
            ),
          })
        }
        onAll={() => onChange({ ...filter, eventIds: null })}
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
        <span className="min-w-[8rem] text-center text-label text-foreground">
          {month ? monthLabel(`${month}-01`) : (rangeLabel(filter.from, filter.to) ?? 'Custom range')}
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
        onOnlyEventsOn={(ids) => onChange({ ...filter, eventIds: ids })}
      />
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
