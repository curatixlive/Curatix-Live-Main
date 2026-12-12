'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  Button,
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@/components/ui';
import type { EventRow } from '@/lib/api/organizer';
import {
  DASHBOARD_WIDGET_META,
  type DashboardLayoutPrefs,
  moveWidgetInOrder,
  toggleWidgetVisibility,
} from '@/lib/organizer/dashboard-layout';
import {
  type CustomDateRange,
  type DatePresetDays,
  istToday,
} from '@/lib/organizer/dashboard-metrics';
import { openPicker } from '@/lib/utils/open-picker';
import { cn } from '@/lib/utils/cn';

const PRESET_OPTIONS: { days: DatePresetDays; label: string; shortLabel: string }[] = [
  { days: 7, label: '7 days', shortLabel: '7d' },
  { days: 30, label: '30 days', shortLabel: '30d' },
  { days: 90, label: '90 days', shortLabel: '90d' },
];

const ALL_EVENTS_VALUE = '__all__';

/**
 * Top control bar for the Organiser Command Centre:
 * - Event selector (All Events vs Individual Event)
 * - Date filter (7d / 30d / 90d / Custom Range)
 * - Reset filters control
 * - Customise Dashboard drawer (show/hide, reorder, restore default)
 */
export function DashboardToolbar({
  events,
  selectedEventId,
  onSelectEvent,
  days,
  onSelectDays,
  customRange,
  onChangeCustomRange,
  onResetFilters,
  hasActiveFilters,
  layout,
  onChangeLayout,
  onResetLayout,
  canViewFinance,
}: {
  events: readonly Pick<EventRow, 'id' | 'title' | 'status'>[];
  selectedEventId: string;
  onSelectEvent: (eventId: string) => void;
  days: DatePresetDays;
  onSelectDays: (days: DatePresetDays) => void;
  customRange: CustomDateRange | null;
  onChangeCustomRange: (next: CustomDateRange | null) => void;
  onResetFilters: () => void;
  hasActiveFilters: boolean;
  layout: DashboardLayoutPrefs;
  onChangeLayout: (next: DashboardLayoutPrefs) => void;
  onResetLayout: () => void;
  canViewFinance: boolean;
}) {
  const [customiseOpen, setCustomiseOpen] = React.useState(false);
  const maxDate = istToday();
  const fromValue = customRange?.from ?? '';
  const toValue = customRange?.to ?? '';
  const hiddenCount = layout.hidden.length;

  const updateDateField = (part: 'from' | 'to', value: string) => {
    if (!value) {
      onChangeCustomRange(null);
      return;
    }
    const nextFrom = part === 'from' ? value : customRange?.from || value;
    const nextTo = part === 'to' ? value : customRange?.to || value;
    const boundedTo = nextTo > maxDate ? maxDate : nextTo;
    const orderedFrom = nextFrom > boundedTo ? boundedTo : nextFrom;
    onChangeCustomRange({ from: orderedFrom, to: boundedTo });
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-card shadow-sm">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        {/* Event Filter */}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center">
          <label
            htmlFor="dashboard-event-filter"
            className="shrink-0 text-caption font-medium text-muted-foreground"
          >
            Scope
          </label>
          <div className="w-full min-w-0 sm:max-w-xs">
            <Select
              value={selectedEventId || ALL_EVENTS_VALUE}
              onValueChange={(value) => onSelectEvent(value === ALL_EVENTS_VALUE ? '' : value)}
            >
              <SelectTrigger
                id="dashboard-event-filter"
                className="h-10 w-full min-w-0 overflow-hidden [&>span]:truncate"
              >
                <SelectValue placeholder="All Events" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_EVENTS_VALUE}>All Events (Global)</SelectItem>
                {events.map((evt) => (
                  <SelectItem key={evt.id} value={evt.id}>
                    {evt.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Date Filter + Customise */}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between xl:justify-end">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="radiogroup"
              aria-label="Date range"
              className="inline-flex rounded-full border border-border bg-sunken p-0.5"
            >
              {PRESET_OPTIONS.map((preset) => {
                const active = !customRange && days === preset.days;
                return (
                  <button
                    key={preset.days}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      onSelectDays(preset.days);
                      onChangeCustomRange(null);
                    }}
                    className={cn(
                      'inline-flex h-8 items-center rounded-full px-2.5 text-caption font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3',
                      active
                        ? 'bg-nav-active text-nav-active-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span className="sm:hidden">{preset.shortLabel}</span>
                    <span className="hidden sm:inline">{preset.label}</span>
                  </button>
                );
              })}
            </div>

            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onResetFilters}
                leftIcon={<RotateCcw className="size-3.5" aria-hidden />}
                className="ml-auto sm:ml-0"
              >
                Reset
              </Button>
            ) : null}
          </div>

          {/* Custom Date Range: equal-width inputs on mobile, inline on larger screens */}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:flex">
            <label htmlFor="dashboard-date-from" className="sr-only">
              Start date
            </label>
            <input
              id="dashboard-date-from"
              type="date"
              max={maxDate}
              value={fromValue}
              onClick={openPicker}
              onChange={(e) => updateDateField('from', e.target.value)}
              className="h-9 w-full min-w-0 rounded-lg border border-border bg-surface px-2 text-caption text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-[8.5rem]"
              aria-label="Custom start date"
            />
            <span className="text-caption text-muted-foreground" aria-hidden>
              to
            </span>
            <label htmlFor="dashboard-date-to" className="sr-only">
              End date
            </label>
            <input
              id="dashboard-date-to"
              type="date"
              max={maxDate}
              value={toValue}
              onClick={openPicker}
              onChange={(e) => updateDateField('to', e.target.value)}
              className="h-9 w-full min-w-0 rounded-lg border border-border bg-surface px-2 text-caption text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-[8.5rem]"
              aria-label="Custom end date"
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCustomiseOpen(true)}
            leftIcon={<SlidersHorizontal className="size-3.5" aria-hidden />}
            className="w-full justify-center sm:w-auto"
          >
            Customise{hiddenCount > 0 ? ` (${hiddenCount} hidden)` : ''}
          </Button>
        </div>
      </div>

      {/* Honest filter capability disclosure */}
      <p className="text-caption text-muted-foreground">
        {selectedEventId
          ? 'Showing event-specific overview, trend, funnel, ticket categories, velocity and gate metrics where supported; Finance & Audience sections note global-only aggregates.'
          : 'Date range updates the Sales Performance trend chart. Select an individual event to unlock event-level views, funnel drop-off and ticket category breakdowns.'}
      </p>

      {/* Customise Dashboard Drawer */}
      <Drawer open={customiseOpen} onOpenChange={setCustomiseOpen}>
        <DrawerContent side="responsive">
          <div className="flex flex-col gap-4">
            <div className="pr-8">
              <DrawerTitle>Customise Dashboard</DrawerTitle>
              <DrawerDescription className="mt-1">
                Show, hide, or reorder widgets for your personal view. Saved on this browser.
              </DrawerDescription>
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <span className="text-caption text-muted-foreground">
                {DASHBOARD_WIDGET_META.length - hiddenCount} of {DASHBOARD_WIDGET_META.length}{' '}
                widgets visible
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onResetLayout}
                leftIcon={<RotateCcw className="size-3.5" aria-hidden />}
              >
                Restore default
              </Button>
            </div>

            <ul className="flex flex-col gap-2">
              {layout.order.map((widgetId, idx) => {
                const meta = DASHBOARD_WIDGET_META.find((w) => w.id === widgetId);
                if (!meta) return null;
                const isVisible = !layout.hidden.includes(widgetId);
                const lockedByPerm = Boolean(meta.requiresFinance && !canViewFinance);
                return (
                  <li
                    key={widgetId}
                    className="flex items-center gap-2 rounded-lg border border-border bg-surface p-3"
                  >
                    <div className="flex shrink-0 flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          onChangeLayout({
                            ...layout,
                            order: moveWidgetInOrder(layout.order, widgetId, 'up'),
                          })
                        }
                        aria-label={`Move ${meta.title} up`}
                        className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowUp className="size-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        disabled={idx === layout.order.length - 1}
                        onClick={() =>
                          onChangeLayout({
                            ...layout,
                            order: moveWidgetInOrder(layout.order, widgetId, 'down'),
                          })
                        }
                        aria-label={`Move ${meta.title} down`}
                        className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowDown className="size-3.5" aria-hidden />
                      </button>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-body-sm font-medium text-foreground">
                        {meta.title}
                        {lockedByPerm ? (
                          <span className="ml-2 text-caption font-normal text-muted-foreground">
                            (Finance permission required)
                          </span>
                        ) : null}
                      </p>
                      <p className="text-caption text-muted-foreground">{meta.description}</p>
                    </div>

                    <Switch
                      checked={isVisible && !lockedByPerm}
                      disabled={lockedByPerm}
                      onCheckedChange={() =>
                        onChangeLayout(toggleWidgetVisibility(layout, widgetId))
                      }
                      aria-label={`Toggle ${meta.title}`}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
