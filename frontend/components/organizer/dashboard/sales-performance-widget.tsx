'use client';

import * as React from 'react';
import { SegmentedControl } from '@/components/ui';
import { TrendLine } from '@/components/organizer/charts';
import { ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';
import { formatMoney } from '@/lib/discovery/format';
import type { EventAnalytics, EventRow, SeriesMetric, SeriesPoint } from '@/lib/api/organizer';
import {
  type CustomDateRange,
  type DatePresetDays,
  inclusiveDays,
  sliceSeriesByRange,
} from '@/lib/organizer/dashboard-metrics';
import { useTimeseries } from '@/lib/organizer/queries';
import { DashboardPermissionNotice } from './dashboard-primitives';

/**
 * Section C — Sales Performance
 *
 * Switchable chart across Revenue | Bookings | Tickets Sold, synchronized with
 * the global Date Filter (7d / 30d / 90d / Custom) and Event Selector.
 */
export function SalesPerformanceWidget({
  selectedEvent,
  eventAnalytics,
  eventAnalyticsLoading,
  eventAnalyticsError,
  onRetryEventAnalytics,
  days,
  customRange,
  canViewFinance,
  canViewAnalytics,
}: {
  selectedEvent: EventRow | null;
  eventAnalytics: EventAnalytics | undefined;
  eventAnalyticsLoading: boolean;
  eventAnalyticsError: boolean;
  onRetryEventAnalytics: () => void;
  days: DatePresetDays;
  customRange: CustomDateRange | null;
  canViewFinance: boolean;
  canViewAnalytics: boolean;
}) {
  const financeAllowed = canViewFinance && !eventAnalytics?.finance_hidden;
  const [metric, setMetric] = React.useState<SeriesMetric>(
    financeAllowed ? 'revenue' : 'tickets',
  );

  React.useEffect(() => {
    if (!financeAllowed && metric === 'revenue') {
      setMetric('tickets');
    }
  }, [financeAllowed, metric]);

  const effectiveDays = customRange ? inclusiveDays(customRange.from, customRange.to) : days;
  const effectiveEnd = customRange?.to;

  const isGlobal = !selectedEvent;
  const globalSeries = useTimeseries(metric, effectiveDays, effectiveEnd);

  const metricOptions = React.useMemo(
    () =>
      [
        ...(financeAllowed ? [{ value: 'revenue' as const, label: 'Revenue' }] : []),
        { value: 'bookings' as const, label: 'Bookings' },
        { value: 'tickets' as const, label: 'Tickets Sold' },
      ] satisfies { value: SeriesMetric; label: string }[],
    [financeAllowed],
  );

  const points: SeriesPoint[] = React.useMemo(() => {
    if (isGlobal) {
      return globalSeries.data?.points ?? [];
    }
    if (!eventAnalytics) return [];
    if (metric === 'revenue') {
      return sliceSeriesByRange(eventAnalytics.sales_timeline, effectiveDays, customRange);
    }
    const windowPoints: SeriesPoint[] = eventAnalytics.booking_window.map((day) => ({
      date: day.date,
      value: metric === 'bookings' ? day.orders : day.seats,
    }));
    return sliceSeriesByRange(windowPoints, effectiveDays, customRange);
  }, [isGlobal, globalSeries.data, eventAnalytics, metric, effectiveDays, customRange]);

  const isPending = isGlobal ? globalSeries.isPending : eventAnalyticsLoading;
  const isError = isGlobal ? globalSeries.isError : eventAnalyticsError;
  const retry = isGlobal ? () => void globalSeries.refetch() : onRetryEventAnalytics;

  const format = React.useCallback(
    (value: number) => (metric === 'revenue' ? formatMoney(value) : value.toLocaleString('en-IN')),
    [metric],
  );

  const rangeLabel = customRange
    ? `${customRange.from} to ${customRange.to}`
    : `Last ${days} days`;

  return (
    <Panel className="h-full">
      <header className="flex flex-col gap-3 border-b border-border px-card py-stack sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-body-sm font-semibold text-foreground">Sales Performance</h2>
          <p className="truncate text-caption text-muted-foreground">
            {selectedEvent ? selectedEvent.title : 'All Events'} · {rangeLabel}
          </p>
        </div>
        {canViewAnalytics || isGlobal ? (
          <SegmentedControl
            value={metric}
            onValueChange={setMetric}
            options={metricOptions}
            aria-label="Sales performance metric"
            className="w-full sm:w-auto"
          />
        ) : null}
      </header>
      <div className="flex flex-1 flex-col justify-center p-card">
        {selectedEvent && !canViewAnalytics ? (
          <DashboardPermissionNotice permission="Analytics" />
        ) : isError ? (
          <ErrorState message="Could not load sales trend." onRetry={retry} />
        ) : isPending ? (
          <Skeleton className="h-44 w-full" />
        ) : (
          <TrendLine
            points={points}
            label={`${metric === 'revenue' ? 'Revenue' : metric === 'bookings' ? 'Bookings' : 'Tickets Sold'} (${rangeLabel})`}
            format={format}
          />
        )}
      </div>
    </Panel>
  );
}
