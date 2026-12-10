'use client';

import * as React from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
} from '@/components/ui';
import { DayPicker } from '@/components/ui/day-picker';
import { addMonths, monthGrid } from '@/lib/discovery/calendar';
import {
  formatLongDate,
  todayLocalDay,
  type DraftSchedule,
  type NormalizedSession,
  type ScheduleDurationType,
  type ScheduleRecurrenceMode,
} from '@/lib/organizer/wizard/schedule';
import { cn } from '@/lib/utils/cn';

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const RECURRENCE_OPTIONS: ReadonlyArray<{
  value: ScheduleRecurrenceMode;
  label: string;
  hint: string;
}> = [
  { value: 'every_day', label: 'Every day', hint: 'Select every date in the chosen range' },
  { value: 'weekdays', label: 'Weekdays', hint: 'Monday through Friday in range' },
  { value: 'weekends', label: 'Weekends', hint: 'Saturday and Sunday in range' },
  { value: 'specific', label: 'Select specific dates', hint: 'Pick any dates individually' },
];

export function ScheduleDateSelector({
  schedule,
  sessionsByDate,
  error,
  onDurationChange,
  onRecurrenceChange,
  onPeriodChange,
  onToggleDate,
  onRemoveDate,
}: {
  schedule: DraftSchedule;
  sessionsByDate: Record<string, NormalizedSession[]>;
  error?: string;
  onDurationChange: (next: ScheduleDurationType) => void;
  onRecurrenceChange: (next: ScheduleRecurrenceMode) => void;
  onPeriodChange: (start: string, end: string) => void;
  onToggleDate: (day: string) => void;
  onRemoveDate: (day: string) => void;
}) {
  const today = React.useMemo(() => todayLocalDay(), []);
  const [calendarOpen, setCalendarOpen] = React.useState(false);
  const firstSelected = schedule.selectedDates[0];
  const [cursor, setCursor] = React.useState<string>(() => firstSelected || today);

  React.useEffect(() => {
    if (firstSelected && !schedule.selectedDates.some((d) => d.slice(0, 7) === cursor.slice(0, 7))) {
      setCursor(firstSelected);
    }
  }, [firstSelected, schedule.selectedDates, cursor]);

  const cells = React.useMemo(() => monthGrid(cursor), [cursor]);
  const monthHeading = React.useMemo(() => {
    const [y, m] = cursor.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, 1));
    return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }, [cursor]);

  const selectedSet = React.useMemo(
    () => new Set(schedule.selectedDates),
    [schedule.selectedDates],
  );
  const yearRange = React.useMemo(() => {
    const current = Number(today.slice(0, 4));
    return { from: current, to: current + 3 };
  }, [today]);

  const showRecurrencePeriod =
    schedule.durationType === 'several_days' && schedule.recurrenceMode !== 'specific';

  return (
    <div className="space-y-6">
      {/* 1. Event duration */}
      <div className="space-y-2.5">
        <Label htmlFor="schedule-duration-control" className="text-body-sm font-semibold">
          1. Event duration
        </Label>
        <SegmentedControl
          aria-label="Event duration"
          size="lg"
          value={schedule.durationType}
          onValueChange={onDurationChange}
          options={[
            { value: 'one_day', label: 'One day' },
            { value: 'several_days', label: 'Several days' },
          ]}
          className="w-full"
        />
      </div>

      {/* 2. Select your event dates */}
      <div
        className="space-y-4"
        data-invalid={error ? 'true' : undefined}
        id="schedule-dates-section"
      >
        <div>
          <h3 className="text-body-sm font-semibold text-foreground">2. Select your event dates</h3>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {schedule.durationType === 'one_day'
              ? 'Choose one event date.'
              : 'Choose dates for your event — consecutive, non-consecutive, or recurring.'}
          </p>
        </div>

        {/* Recurrence options ONLY for Several days */}
        {schedule.durationType === 'several_days' ? (
          <div className="space-y-3">
            <div
              role="radiogroup"
              aria-label="Date selection mode"
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {RECURRENCE_OPTIONS.map((opt) => {
                const active = schedule.recurrenceMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onRecurrenceChange(opt.value)}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 text-left text-body-sm transition',
                      active
                        ? 'border-primary bg-primary/10 font-semibold text-foreground ring-1 ring-primary'
                        : 'border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground',
                    )}
                  >
                    <span className="block truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {showRecurrencePeriod ? (
              <div className="rounded-xl border border-border bg-sunken/70 p-3.5">
                <p className="mb-2.5 text-caption font-medium text-foreground">
                  {RECURRENCE_OPTIONS.find((o) => o.value === schedule.recurrenceMode)?.hint}
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="recurrence-range-start" className="text-caption">
                      From date
                    </Label>
                    <DayPicker
                      id="recurrence-range-start"
                      value={schedule.rangeStart || null}
                      min={today}
                      yearRange={yearRange}
                      placeholder="Select start date"
                      onChange={(nextStart) => {
                        const nextEnd =
                          schedule.rangeEnd && schedule.rangeEnd >= nextStart
                            ? schedule.rangeEnd
                            : nextStart;
                        onPeriodChange(nextStart, nextEnd);
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="recurrence-range-end" className="text-caption">
                      To date
                    </Label>
                    <DayPicker
                      id="recurrence-range-end"
                      value={schedule.rangeEnd || null}
                      min={schedule.rangeStart || today}
                      yearRange={yearRange}
                      placeholder="Select end date"
                      onChange={(nextEnd) => {
                        const nextStart =
                          schedule.rangeStart && schedule.rangeStart <= nextEnd
                            ? schedule.rangeStart
                            : nextEnd;
                        onPeriodChange(nextStart, nextEnd);
                      }}
                    />
                  </div>
                </div>
                <p className="mt-2 text-caption text-muted-foreground">
                  You can still open the calendar below to add or remove individual days.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Trigger input + calendar popup (opens on click instead of permanently inline) */}
        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              id="schedule-date-trigger"
              aria-haspopup="dialog"
              aria-expanded={calendarOpen}
              className={cn(
                'flex h-11 w-full items-center justify-between gap-2 rounded-xl border bg-surface px-3.5 text-left text-body-sm shadow-sm transition',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                error
                  ? 'border-destructive ring-1 ring-destructive/40'
                  : 'border-input hover:border-border-strong',
              )}
            >
              <span
                className={cn(
                  'min-w-0 truncate',
                  schedule.selectedDates.length === 0
                    ? 'text-muted-foreground/60'
                    : 'font-medium text-foreground',
                )}
              >
                {schedule.selectedDates.length === 0
                  ? schedule.durationType === 'one_day'
                    ? 'Select event date'
                    : 'Select event start & end dates'
                  : schedule.selectedDates.length === 1
                    ? formatLongDate(schedule.selectedDates[0])
                    : `${formatLongDate(schedule.selectedDates[0])} – ${formatLongDate(schedule.selectedDates[schedule.selectedDates.length - 1])} (${schedule.selectedDates.length} dates)`}
              </span>
              <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={8}
            className="w-[min(22rem,calc(100vw-1rem))] p-3.5 shadow-xl sm:p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-body-sm font-semibold text-foreground">
                <CalendarDays className="size-4 text-primary" aria-hidden />
                {monthHeading}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Previous month"
                  onClick={() => setCursor((prev) => addMonths(prev, -1))}
                  className="size-8"
                >
                  <ChevronLeft className="size-4" aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Next month"
                  onClick={() => setCursor((prev) => addMonths(prev, 1))}
                  className="size-8"
                >
                  <ChevronRight className="size-4" aria-hidden />
                </Button>
              </div>
            </div>

            <div
              role="grid"
              aria-label={monthHeading}
              className="grid grid-cols-7 gap-1 text-center"
            >
              {WEEKDAY_HEADERS.map((weekday) => (
                <div
                  key={weekday}
                  className="py-1.5 text-caption font-medium text-muted-foreground"
                >
                  {weekday}
                </div>
              ))}
              {cells.map((cell, cellIdx) => {
                if (!cell.iso || cell.day === null) {
                  return <div key={`blank-${cellIdx}`} className="h-10" aria-hidden />;
                }
                const cellIso = cell.iso;
                const disabled = cellIso < today;
                const selected = selectedSet.has(cellIso);
                const configuredCount = (sessionsByDate[cellIso] ?? []).filter(
                  (s) => s.isActive,
                ).length;
                return (
                  <button
                    key={cellIso}
                    type="button"
                    disabled={disabled}
                    aria-label={formatLongDate(cellIso)}
                    aria-pressed={selected}
                    onClick={() => {
                      onToggleDate(cellIso);
                      if (schedule.durationType === 'one_day') {
                        setCalendarOpen(false);
                      }
                    }}
                    className={cn(
                      'relative flex h-10 flex-col items-center justify-center rounded-xl text-body-sm tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      disabled && 'cursor-not-allowed opacity-35',
                      !disabled && !selected && 'text-foreground hover:bg-sunken',
                      selected && 'bg-primary font-semibold text-primary-foreground shadow-sm',
                    )}
                  >
                    <span>{cell.day}</span>
                    {configuredCount > 0 ? (
                      <span
                        aria-hidden
                        className={cn(
                          'mt-0.5 size-1.5 rounded-full',
                          selected ? 'bg-primary-foreground/90' : 'bg-primary',
                        )}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-caption text-muted-foreground">
              <span>
                {schedule.durationType === 'one_day'
                  ? 'Select a single date'
                  : `${schedule.selectedDates.length} selected`}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCalendarOpen(false)}
              >
                Done
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        {error ? (
          <p className="text-caption font-medium text-foreground" role="alert">
            {error}
          </p>
        ) : null}

        {/* Selected event dates summary */}
        <div className="rounded-2xl border border-border bg-surface p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-body-sm font-semibold text-foreground">Selected event dates</h4>
            <Badge variant="default">
              {schedule.selectedDates.length}{' '}
              {schedule.selectedDates.length === 1 ? 'day' : 'days'}
            </Badge>
          </div>
          {schedule.selectedDates.length === 0 ? (
            <p className="mt-2 text-caption text-muted-foreground">
              No dates selected yet. Click the date field above to choose{' '}
              {schedule.durationType === 'one_day' ? 'a date' : 'dates'}.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border/60">
              {schedule.selectedDates.map((day) => {
                const count = (sessionsByDate[day] ?? []).filter((s) => s.isActive).length;
                return (
                  <li
                    key={day}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="text-body-sm font-medium text-foreground">
                        {formatLongDate(day)}
                      </span>
                      {count > 0 ? (
                        <Badge variant="outline" className="text-caption">
                          {count} {count === 1 ? 'session' : 'sessions'}
                        </Badge>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveDate(day)}
                      aria-label={`Remove ${formatLongDate(day)}`}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-caption font-medium text-destructive transition hover:bg-destructive/10"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
