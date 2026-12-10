'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, Globe2, Heart, MapPin, Repeat, Users, Wallet } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { fetchCommunity } from '@/lib/api/community';
import { BarList } from '@/components/organizer/charts';
import { ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';
import { formatMoney } from '@/lib/discovery/format';
import { useActiveOrganization } from '@/lib/organizer/active-organization';
import type { Audience, EventAnalytics, EventRow } from '@/lib/api/organizer';
import { useBreakdown, useCampaignOverview, useOrganizerEarnings } from '@/lib/organizer/queries';
import { DashboardMetricTile, DashboardPermissionNotice } from './dashboard-primitives';

/**
 * Section H — Audience Insights
 *
 * Uses shared equal-height `DashboardMetricTile` cells so labels never wrap
 * unevenly across 320px–1920px viewports.
 */
export function AudienceInsightsWidget({
  audience,
  loading,
  error,
  onRetry,
  selectedEvent,
  eventAnalytics,
  canViewFinance,
  canViewAnalytics,
}: {
  audience: Audience | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  selectedEvent: EventRow | null;
  eventAnalytics: EventAnalytics | undefined;
  canViewFinance: boolean;
  canViewAnalytics: boolean;
}) {
  const { organization } = useActiveOrganization();
  const orgId = organization?.id;
  const earnings = useOrganizerEarnings();
  const campaignOverview = useCampaignOverview(!selectedEvent);
  const cityBreakdown = useBreakdown('revenue_by_city', 5);

  const community = useQuery({
    queryKey: ['organizer', 'community', orgId],
    queryFn: () => fetchCommunity(orgId!),
    enabled: Boolean(orgId),
    staleTime: 60_000,
  });

  const isSingle = Boolean(selectedEvent && eventAnalytics);
  const evtAud = eventAnalytics?.audience;
  const newCustomers = isSingle
    ? (evtAud?.first_time ?? 0)
    : Math.max(0, (audience?.customers ?? 0) - (audience?.repeat_customers ?? 0));
  const repeatCustomers = isSingle ? (evtAud?.repeat ?? 0) : (audience?.repeat_customers ?? 0);
  const repeatPct = isSingle ? (evtAud?.repeat_pct ?? null) : (audience?.repeat_pct ?? null);

  const ltvTop = !selectedEvent ? (campaignOverview.data?.top_customers?.[0] ?? null) : null;
  const avgSpendMinor = isSingle
    ? (eventAnalytics?.avg_per_attendee_minor ?? null)
    : (earnings.data?.avg_revenue_per_attendee_minor ?? null);

  const followerCount = community.data?.organization?.follower_count ?? null;
  const reviews = community.data?.reviews ?? null;
  const cityItems = cityBreakdown.data?.items ?? [];
  const topCities = campaignOverview.data?.cities ?? [];
  const financeMasked = !canViewFinance || Boolean(eventAnalytics?.finance_hidden);

  return (
    <Panel
      title="Audience Insights"
      subtitle={
        isSingle
          ? `${selectedEvent?.title} · buyer mix & local reach`
          : 'Organiser-wide buyer loyalty, customer value, cities & community'
      }
      actions={
        <Link
          href="/dashboard/customers"
          className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-primary underline-offset-4 hover:underline"
        >
          Customers
          <ArrowRight className="size-3" aria-hidden />
        </Link>
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col justify-between gap-4 p-card">
        {selectedEvent && !canViewAnalytics ? (
          <DashboardPermissionNotice permission="Analytics" />
        ) : error ? (
          <ErrorState message="Could not load audience insights." onRetry={onRetry} />
        ) : loading ? (
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
              <DashboardMetricTile
                icon={<Users className="size-3.5" aria-hidden />}
                label="New buyers"
                value={newCustomers.toLocaleString('en-IN')}
                subtext={`${repeatCustomers.toLocaleString('en-IN')} repeat buyers`}
              />

              <DashboardMetricTile
                icon={<Repeat className="size-3.5" aria-hidden />}
                label="Repeat rate"
                value={repeatPct === null ? '—' : `${repeatPct}%`}
                subtext="Multi-order share"
              />

              <DashboardMetricTile
                icon={<Wallet className="size-3.5" aria-hidden />}
                label={isSingle ? 'Avg per attendee' : 'Avg customer LTV'}
                value={financeMasked ? 'Restricted' : formatMoney(avgSpendMinor)}
                subtext={
                  financeMasked
                    ? 'Finance permission required'
                    : ltvTop
                      ? `Top LTV ${formatMoney(ltvTop.lifetime_value_minor)}`
                      : 'Paying attendees'
                }
              />

              <DashboardMetricTile
                icon={<Heart className="size-3.5" aria-hidden />}
                label="Community"
                value={
                  followerCount !== null
                    ? `${followerCount.toLocaleString('en-IN')} followers`
                    : '—'
                }
                subtext={
                  reviews && reviews.average !== null
                    ? `${reviews.average.toFixed(1)}★ (${reviews.count} reviews)`
                    : 'No reviews yet'
                }
              />
            </dl>

            {/* Locations */}
            {isSingle ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-sunken/40 p-3 text-caption">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <MapPin className="size-3.5 shrink-0 text-primary" aria-hidden />
                  Local audience share ({selectedEvent?.city}):
                </span>
                <strong className="tabular-nums text-foreground">
                  {evtAud?.local_pct === null || evtAud?.local_pct === undefined
                    ? 'Not enough located views'
                    : `${evtAud.local_pct}% local (${evtAud.located_views ?? 0} located views)`}
                </strong>
              </div>
            ) : !financeMasked && cityItems.length > 0 ? (
              <div className="flex flex-col gap-2">
                <p className="inline-flex items-center gap-1.5 text-caption font-medium text-muted-foreground">
                  <Globe2 className="size-3.5 shrink-0 text-primary" aria-hidden />
                  Top buyer locations (by revenue)
                </p>
                <BarList
                  items={cityItems}
                  format={formatMoney}
                  emptyLabel="No city sales recorded yet."
                />
              </div>
            ) : topCities.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 text-caption">
                <span className="text-muted-foreground">Active cities:</span>
                {topCities.slice(0, 6).map((city) => (
                  <span
                    key={city}
                    className="rounded-full border border-border bg-sunken px-2.5 py-0.5 text-foreground"
                  >
                    {city}
                  </span>
                ))}
              </div>
            ) : null}

            {isSingle && evtAud && evtAud.savers > 0 ? (
              <p className="text-caption text-muted-foreground">
                Waitlist / saves interest: {evtAud.saved_then_booked} of {evtAud.savers} event
                savers booked
                {evtAud.interest_conversion_pct !== null
                  ? ` (${evtAud.interest_conversion_pct}% interest conversion)`
                  : ''}
                .
              </p>
            ) : null}
          </>
        )}
      </div>
    </Panel>
  );
}
