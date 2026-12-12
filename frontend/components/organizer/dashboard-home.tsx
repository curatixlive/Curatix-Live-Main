'use client';

import * as React from 'react';
import type { CoHostedEvent } from '@/lib/api/event-access-admin';
import type { EventRow, EventStatus } from '@/lib/api/organizer';
import { useScope } from '@/lib/identity/scope';
import { useActiveOrganization } from '@/lib/organizer/active-organization';
import {
  DASHBOARD_WIDGET_META,
  type DashboardLayoutPrefs,
  type DashboardWidgetId,
  defaultDashboardLayout,
  loadDashboardLayout,
  saveDashboardLayout,
} from '@/lib/organizer/dashboard-layout';
import {
  type CustomDateRange,
  type DatePresetDays,
  deriveBusinessInsights,
  inclusiveDays,
  summarizeTicketCategories,
} from '@/lib/organizer/dashboard-metrics';
import {
  uniquePageRows,
  useAudience,
  useBreakdown,
  useCoHostedEvents,
  useEventAnalytics,
  useEventRows,
  useOrganizerEarnings,
  useOrganizerFunnel,
  useOrganizerInsights,
  useOrganizerRefundRequests,
  useOverview,
  useOwnerEventTiers,
  useSettlements,
} from '@/lib/organizer/queries';
import { AudienceInsightsWidget } from './dashboard/audience-insights-widget';
import { AttendanceCheckinWidget } from './dashboard/attendance-checkin-widget';
import { BusinessInsightsWidget } from './dashboard/business-insights-widget';
import { BusinessOverviewWidget } from './dashboard/business-overview-widget';
import { DashboardToolbar } from './dashboard/dashboard-toolbar';
import { EventOperationsWidget } from './dashboard/event-operations-widget';
import { EventPerformanceWidget } from './dashboard/event-performance-widget';
import { FinanceSettlementsWidget } from './dashboard/finance-settlements-widget';
import { RecentActivityWidget } from './dashboard/recent-activity-widget';
import { SalesFunnelWidget } from './dashboard/sales-funnel-widget';
import { SalesPerformanceWidget } from './dashboard/sales-performance-widget';
import { SalesVelocityWidget } from './dashboard/sales-velocity-widget';
import { TicketPerformanceWidget } from './dashboard/ticket-performance-widget';
import { Panel } from './primitives';
import { cn } from '@/lib/utils/cn';

const META_BY_ID = new Map(DASHBOARD_WIDGET_META.map((item) => [item.id, item]));

function coHostedToEventRow(row: CoHostedEvent): EventRow {
  return {
    id: row.event_id,
    title: row.title,
    status: (row.status as EventStatus) || 'live',
    venue: row.venue,
    city: row.city,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    poster_url: row.poster_url,
    organization_id: '',
    organization_name: row.host,
    organization_verified_level: 'verified',
    ticket_type_count: row.capacity > 0 ? 1 : 0,
    capacity: row.capacity,
    sold: row.tickets_sold,
    revenue_minor: row.revenue_minor ?? 0,
    checkins: row.checked_in,
    waitlist: 0,
    from_price_minor: null,
    tickets_available: Math.max(0, row.capacity - row.tickets_sold),
    version: 1,
    created_at: row.starts_at,
    moderation_note: '',
    submitted_at: null,
  };
}

/**
 * Organiser Dashboard Command Centre (`/dashboard`).
 *
 * Modular, responsive SaaS dashboard combining 12 real-data widgets with global
 * Event + Date filters, deterministic insights, strict finance/analytics
 * permission enforcement, and per-organiser `localStorage` widget customisation.
 */
export function DashboardHome() {
  const { user, isOrganizer } = useScope();
  const { organization } = useActiveOrganization();
  const orgId = organization?.id ?? null;

  // Global dashboard filters
  const [selectedEventId, setSelectedEventId] = React.useState<string>('');
  const [days, setDays] = React.useState<DatePresetDays>(30);
  const [customRange, setCustomRange] = React.useState<CustomDateRange | null>(null);

  // Per-organiser layout preferences hydrated after mount to preserve SSR parity
  const [layout, setLayout] = React.useState<DashboardLayoutPrefs>(defaultDashboardLayout);
  const [layoutHydrated, setLayoutHydrated] = React.useState(false);

  React.useEffect(() => {
    setLayout(loadDashboardLayout(user?.id, orgId));
    setLayoutHydrated(true);
  }, [user?.id, orgId]);

  const handleLayoutChange = React.useCallback(
    (next: DashboardLayoutPrefs) => {
      setLayout(next);
      if (layoutHydrated) {
        saveDashboardLayout(user?.id, orgId, next);
      }
    },
    [layoutHydrated, user?.id, orgId],
  );

  const handleResetLayout = React.useCallback(() => {
    const defaults = defaultDashboardLayout();
    handleLayoutChange(defaults);
  }, [handleLayoutChange]);

  const handleResetFilters = React.useCallback(() => {
    setSelectedEventId('');
    setDays(30);
    setCustomRange(null);
  }, []);

  // Shared core queries
  const coHostedQuery = useCoHostedEvents(!isOrganizer);
  const overviewQuery = useOverview();
  const earningsQuery = useOrganizerEarnings();
  const eventRowsQuery = useEventRows({});
  const funnelQuery = useOrganizerFunnel();
  const bookingsBreakdownQuery = useBreakdown('bookings_by_status', 8);
  const serverInsightsQuery = useOrganizerInsights();
  const audienceQuery = useAudience();
  const settlementsQuery = useSettlements(isOrganizer);
  const refundRequestsQuery = useOrganizerRefundRequests('pending', isOrganizer);

  const ownedEvents = React.useMemo(
    () => uniquePageRows(eventRowsQuery.data?.pages),
    [eventRowsQuery.data?.pages],
  );

  const coHostedMap = React.useMemo(() => {
    const map = new Map<string, CoHostedEvent>();
    for (const item of coHostedQuery.data ?? []) {
      map.set(item.event_id, item);
    }
    return map;
  }, [coHostedQuery.data]);

  const allEvents = React.useMemo(() => {
    const seen = new Set(ownedEvents.map((e) => e.id));
    const merged = [...ownedEvents];
    for (const co of coHostedQuery.data ?? []) {
      if (!seen.has(co.event_id)) {
        seen.add(co.event_id);
        merged.push(coHostedToEventRow(co));
      }
    }
    return merged;
  }, [ownedEvents, coHostedQuery.data]);

  const selectedEvent = React.useMemo(
    () => allEvents.find((e) => e.id === selectedEventId) ?? null,
    [allEvents, selectedEventId],
  );

  // Selected event deep-dive queries (only fire when permitted & an event is selected)
  const effectiveDays = customRange ? inclusiveDays(customRange.from, customRange.to) : days;
  const selectedCoHost = selectedEventId ? coHostedMap.get(selectedEventId) : undefined;
  const canViewAnalytics = React.useMemo(() => {
    if (isOrganizer) return true;
    if (selectedCoHost) return Boolean(selectedCoHost.permissions.analytics);
    return (coHostedQuery.data ?? []).some((e) => e.permissions.analytics);
  }, [isOrganizer, selectedCoHost, coHostedQuery.data]);

  const eventAnalyticsQuery = useEventAnalytics(
    selectedEventId && canViewAnalytics ? selectedEventId : null,
    effectiveDays,
  );
  const eventTiersQuery = useOwnerEventTiers(selectedEventId || null);

  // Role-based finance permission check
  const canViewFinance = React.useMemo(() => {
    if (isOrganizer) return true;
    if (selectedCoHost) {
      return (
        Boolean(selectedCoHost.permissions.finance) && !eventAnalyticsQuery.data?.finance_hidden
      );
    }
    return false;
  }, [isOrganizer, selectedCoHost, eventAnalyticsQuery.data?.finance_hidden]);

  const funnelRows = React.useMemo(
    () => uniquePageRows(funnelQuery.data?.pages),
    [funnelQuery.data?.pages],
  );
  const settlementRows = React.useMemo(
    () => uniquePageRows(settlementsQuery.data?.pages),
    [settlementsQuery.data?.pages],
  );
  const pendingRefundRequests = React.useMemo(
    () => refundRequestsQuery.data?.data ?? [],
    [refundRequestsQuery.data?.data],
  );

  const ticketCategoriesForInsights = React.useMemo(() => {
    if (!selectedEvent) return [];
    return summarizeTicketCategories({
      rawTiers: eventTiersQuery.data ?? [],
      tierAnalytics: eventAnalyticsQuery.data?.tiers ?? [],
      canViewFinance,
    });
  }, [selectedEvent, eventTiersQuery.data, eventAnalyticsQuery.data?.tiers, canViewFinance]);

  const insights = React.useMemo(
    () =>
      deriveBusinessInsights({
        overview: overviewQuery.data,
        earnings: earningsQuery.data,
        eventRows: allEvents,
        pendingRefundRequests,
        settlements: settlementRows,
        audience: audienceQuery.data,
        serverInsights: serverInsightsQuery.data ?? [],
        selectedEvent,
        ticketCategories: ticketCategoriesForInsights,
        canViewFinance,
      }),
    [
      overviewQuery.data,
      earningsQuery.data,
      allEvents,
      pendingRefundRequests,
      settlementRows,
      audienceQuery.data,
      serverInsightsQuery.data,
      selectedEvent,
      ticketCategoriesForInsights,
      canViewFinance,
    ],
  );

  const hasActiveFilters = Boolean(selectedEventId || customRange || days !== 30);

  const renderWidget = (id: DashboardWidgetId) => {
    switch (id) {
      case 'overview':
        return (
          <BusinessOverviewWidget
            overview={overviewQuery.data}
            earnings={earningsQuery.data}
            bookingsByStatus={bookingsBreakdownQuery.data?.items}
            funnelRows={funnelRows}
            selectedEvent={selectedEvent}
            eventAnalytics={eventAnalyticsQuery.data}
            loading={
              selectedEvent
                ? eventAnalyticsQuery.isPending
                : overviewQuery.isPending || earningsQuery.isPending
            }
            error={
              selectedEvent
                ? eventAnalyticsQuery.isError
                : overviewQuery.isError || earningsQuery.isError
            }
            onRetry={() => {
              if (selectedEvent) {
                void eventAnalyticsQuery.refetch();
              } else {
                void overviewQuery.refetch();
                void earningsQuery.refetch();
              }
            }}
            canViewFinance={canViewFinance}
          />
        );

      case 'insights':
        return (
          <BusinessInsightsWidget
            insights={insights}
            loading={eventRowsQuery.isPending || overviewQuery.isPending}
          />
        );

      case 'sales_performance':
        return (
          <SalesPerformanceWidget
            selectedEvent={selectedEvent}
            eventAnalytics={eventAnalyticsQuery.data}
            eventAnalyticsLoading={
              Boolean(selectedEvent && canViewAnalytics) && eventAnalyticsQuery.isPending
            }
            eventAnalyticsError={
              Boolean(selectedEvent && canViewAnalytics) && eventAnalyticsQuery.isError
            }
            onRetryEventAnalytics={() => void eventAnalyticsQuery.refetch()}
            days={days}
            customRange={customRange}
            canViewFinance={canViewFinance}
            canViewAnalytics={canViewAnalytics}
          />
        );

      case 'sales_funnel':
        return (
          <SalesFunnelWidget
            selectedEvent={selectedEvent}
            eventAnalytics={eventAnalyticsQuery.data}
            funnelRows={funnelRows}
            bookingsByStatus={bookingsBreakdownQuery.data?.items}
            loading={
              selectedEvent && canViewAnalytics
                ? eventAnalyticsQuery.isPending
                : funnelQuery.isPending
            }
            error={
              selectedEvent && canViewAnalytics ? eventAnalyticsQuery.isError : funnelQuery.isError
            }
            onRetry={() =>
              void (selectedEvent ? eventAnalyticsQuery.refetch() : funnelQuery.refetch())
            }
            canViewAnalytics={canViewAnalytics}
          />
        );

      case 'ticket_performance':
        return (
          <TicketPerformanceWidget
            events={allEvents}
            selectedEvent={selectedEvent}
            selectedEventAnalytics={eventAnalyticsQuery.data?.tiers}
            selectedEventTiers={eventTiersQuery.data}
            canViewFinance={canViewFinance}
            canViewAnalytics={canViewAnalytics}
          />
        );

      case 'sales_velocity':
        return (
          <SalesVelocityWidget
            overview={overviewQuery.data}
            events={allEvents}
            selectedEvent={selectedEvent}
            eventAnalytics={eventAnalyticsQuery.data}
            loading={
              selectedEvent && canViewAnalytics
                ? eventAnalyticsQuery.isPending
                : overviewQuery.isPending || eventRowsQuery.isPending
            }
            error={
              selectedEvent && canViewAnalytics
                ? eventAnalyticsQuery.isError
                : overviewQuery.isError || eventRowsQuery.isError
            }
            onRetry={() => {
              if (selectedEvent) {
                void eventAnalyticsQuery.refetch();
              } else {
                void overviewQuery.refetch();
                void eventRowsQuery.refetch();
              }
            }}
            canViewAnalytics={canViewAnalytics}
          />
        );

      case 'event_performance':
        return (
          <EventPerformanceWidget
            events={allEvents}
            funnelRows={funnelRows}
            selectedEventId={selectedEventId}
            loading={eventRowsQuery.isPending}
            error={eventRowsQuery.isError}
            onRetry={() => void eventRowsQuery.refetch()}
            canViewFinance={canViewFinance}
          />
        );

      case 'audience':
        return (
          <AudienceInsightsWidget
            audience={audienceQuery.data}
            loading={
              selectedEvent && canViewAnalytics
                ? eventAnalyticsQuery.isPending
                : audienceQuery.isPending
            }
            error={
              selectedEvent && canViewAnalytics
                ? eventAnalyticsQuery.isError
                : audienceQuery.isError
            }
            onRetry={() =>
              void (selectedEvent ? eventAnalyticsQuery.refetch() : audienceQuery.refetch())
            }
            selectedEvent={selectedEvent}
            eventAnalytics={eventAnalyticsQuery.data}
            canViewFinance={canViewFinance}
            canViewAnalytics={canViewAnalytics}
          />
        );

      case 'operations':
        return (
          <EventOperationsWidget
            events={allEvents}
            selectedEventId={selectedEventId}
            pendingRefundRequests={pendingRefundRequests}
            loading={eventRowsQuery.isPending}
            error={eventRowsQuery.isError}
            onRetry={() => void eventRowsQuery.refetch()}
            canViewFinance={canViewFinance}
          />
        );

      case 'attendance':
        return (
          <AttendanceCheckinWidget
            overview={overviewQuery.data}
            events={allEvents}
            selectedEvent={selectedEvent}
            eventAnalytics={eventAnalyticsQuery.data}
            loading={selectedEvent ? eventAnalyticsQuery.isPending : eventRowsQuery.isPending}
            error={selectedEvent ? eventAnalyticsQuery.isError : eventRowsQuery.isError}
            onRetry={() =>
              void (selectedEvent ? eventAnalyticsQuery.refetch() : eventRowsQuery.refetch())
            }
          />
        );

      case 'finance':
        return (
          <FinanceSettlementsWidget
            settlements={settlementRows}
            selectedEvent={selectedEvent}
            loading={isOrganizer ? settlementsQuery.isPending : false}
            error={isOrganizer ? settlementsQuery.isError : false}
            onRetry={() => void settlementsQuery.refetch()}
            canViewFinance={canViewFinance}
          />
        );

      case 'recent_activity':
        return <RecentActivityWidget />;
    }
  };

  return (
    <div className="flex flex-col gap-block-lg">
      <DashboardToolbar
        events={allEvents}
        selectedEventId={selectedEventId}
        onSelectEvent={setSelectedEventId}
        days={days}
        onSelectDays={setDays}
        customRange={customRange}
        onChangeCustomRange={setCustomRange}
        onResetFilters={handleResetFilters}
        hasActiveFilters={hasActiveFilters}
        layout={layout}
        onChangeLayout={handleLayoutChange}
        onResetLayout={handleResetLayout}
        canViewFinance={canViewFinance}
      />

      <div className="grid grid-cols-1 items-stretch gap-block lg:grid-cols-12">
        {layout.order.map((widgetId) => {
          if (layout.hidden.includes(widgetId)) return null;
          const meta = META_BY_ID.get(widgetId);
          if (!meta) return null;
          if (meta.requiresFinance && !canViewFinance) return null;

          return (
            <div
              key={widgetId}
              className={cn(
                'flex min-w-0 flex-col',
                meta.span === 'full' ? 'lg:col-span-12' : 'lg:col-span-6',
              )}
            >
              {renderWidget(widgetId)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Re-exported so the dashboard page keeps its single import. */
export { Panel };
