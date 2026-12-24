'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ANALYTICS_RANGES,
  fetchAnalytics,
  type AnalyticsRange,
  type CommunityAnalytics,
} from '@/lib/api/community-dashboard';
import { errorMessage } from '@/lib/api/errors';
import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';

const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00Z`),
  );

/** `null` is "not recorded" and is drawn as a dash with a reason — never as 0. */
export function Figure({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | null;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-card">
      <span className="text-caption text-muted-foreground">{label}</span>
      <span className="text-h3 font-bold tabular-nums">
        {value === null ? <span aria-label="Not available">—</span> : value.toLocaleString('en-IN')}
      </span>
      {hint ? <span className="text-caption text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

export function Bars({ series }: { series: CommunityAnalytics['estimated']['series'] }) {
  const max = Math.max(1, ...series.map((s) => s.profile_visits));
  const total = series.reduce((n, s) => n + s.profile_visits, 0);
  return (
    <div>
      <div
        role="img"
        aria-label={`Estimated profile visits per day, ${dateLabel(series[0]!.date)} to ${dateLabel(
          series[series.length - 1]!.date,
        )}: ${total} in total`}
        className="flex h-32 items-end gap-0.5"
      >
        {series.map((s) => (
          <div
            key={s.date}
            title={`${dateLabel(s.date)}: ${s.profile_visits} visits`}
            className="min-w-px flex-1 rounded-t-sm bg-primary/70"
            style={{ height: `${Math.max(2, (s.profile_visits / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-caption text-muted-foreground">
        <span>{dateLabel(series[0]!.date)}</span>
        <span>{dateLabel(series[series.length - 1]!.date)}</span>
      </div>
      <details className="mt-3 text-body-sm">
        <summary className="cursor-pointer font-medium">Show as a table</summary>
        <table className="mt-2 w-full max-w-md text-left text-caption">
          <thead>
            <tr>
              <th className="py-1 pr-4">Day</th>
              <th className="py-1 pr-4">Visits</th>
              <th className="py-1">Video plays</th>
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.date} className="border-t border-border">
                <td className="py-1 pr-4">{dateLabel(s.date)}</td>
                <td className="py-1 pr-4 tabular-nums">{s.profile_visits}</td>
                <td className="py-1 tabular-nums">{s.video_plays}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export function AnalyticsSection() {
  const org = useCommunityOrg();
  const [range, setRange] = React.useState<AnalyticsRange>(30);
  const q = useQuery({
    queryKey: ['community', 'analytics', org.id, range],
    queryFn: () => fetchAnalytics(org.id, range),
  });
  const d = q.data;
  return (
    <div className="flex flex-col gap-stack">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm text-muted-foreground">
          {d
            ? `${dateLabel(d.window_start)} – ${dateLabel(d.window_end)} (India time)`
            : 'Loading the window…'}
        </p>
        <SegmentedControl
          aria-label="Date range"
          value={String(range) as '7' | '30' | '90'}
          onValueChange={(v) => setRange(Number(v) as AnalyticsRange)}
          options={ANALYTICS_RANGES.map((r) => ({
            value: String(r) as '7' | '30' | '90',
            label: `${r} days`,
          }))}
        />
      </div>

      {q.isPending ? (
        <Skeleton className="h-72 w-full" />
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : d ? (
        <>
          <Panel
            title="Audience (counted)"
            subtitle="Exact: counted from followers, posts and reviews that exist."
          >
            <div className="grid gap-3 p-card sm:grid-cols-3">
              <Figure label="Followers" value={d.exact.followers_total} />
              <Figure
                label="New followers"
                value={d.exact.followers_gained}
                hint={`in ${d.range_days} days`}
              />
              <Figure label="Posts published" value={d.exact.posts_published} />
              <Figure label="Likes received" value={d.exact.likes_received} />
              <Figure label="Comments received" value={d.exact.comments_received} />
              <Figure label="Reviews received" value={d.exact.reviews_received} />
            </div>
          </Panel>

          <Panel title="Visits and plays (estimated)" subtitle={d.estimated.note}>
            <div className="flex flex-col gap-4 p-card">
              {d.recorded_since === null ? (
                <p className="text-body-sm">
                  <strong>Nothing has been recorded yet.</strong> Visits and video plays appear here
                  once somebody opens your page. Until then these are unavailable, not zero.
                </p>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Figure label="Profile visits" value={d.estimated.profile_visits} />
                    <Figure label="Video plays" value={d.estimated.video_plays} />
                  </div>
                  <p className="text-caption text-muted-foreground">
                    Recorded since {dateLabel(d.recorded_since)}.
                    {d.covers_full_window
                      ? ''
                      : ' Earlier days in this range were not tracked, so they are left out rather than counted as zero.'}
                  </p>
                  {d.estimated.series.length > 0 ? <Bars series={d.estimated.series} /> : null}
                </>
              )}
              {Object.entries(d.unavailable).map(([k, reason]) => (
                <p key={k} className="text-caption text-muted-foreground">
                  {reason}
                </p>
              ))}
            </div>
          </Panel>
        </>
      ) : null}
    </div>
  );
}
