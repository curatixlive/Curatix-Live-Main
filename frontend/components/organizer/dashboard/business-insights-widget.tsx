'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertCircle, AlertTriangle, ArrowRight, Lightbulb, Sparkles } from 'lucide-react';
import type { DashboardInsight, InsightSeverity } from '@/lib/organizer/dashboard-metrics';
import { Panel, Skeleton, StatusPill } from '@/components/organizer/primitives';

const SEVERITY_CONFIG: Record<
  InsightSeverity,
  { label: string; tone: 'danger' | 'warning' | 'info'; icon: React.ReactNode }
> = {
  critical: {
    label: 'Action needed',
    tone: 'danger',
    icon: <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />,
  },
  warning: {
    label: 'Watch',
    tone: 'warning',
    icon: <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />,
  },
  info: {
    label: 'Highlight',
    tone: 'info',
    icon: <Sparkles className="size-4 shrink-0 text-primary" aria-hidden />,
  },
};

/**
 * Section B — Actionable Business Insights (Rule-Based)
 *
 * Uses uniform-height grid cards (`h-full justify-between`) and clamped text so
 * long explanations never distort neighbouring insight cards across desktop
 * (3-col), tablet (2-col), and mobile (1-col) breakpoints.
 */
export function BusinessInsightsWidget({
  insights,
  loading,
}: {
  insights: readonly DashboardInsight[];
  loading: boolean;
}) {
  return (
    <Panel
      title="Business Insights"
      subtitle="Rule-based signals derived from live sales, events and operational queues."
      actions={
        <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
          <Lightbulb className="size-3.5 text-primary" aria-hidden />
          Deterministic rules
        </span>
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col p-card">
        {loading ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Skeleton className="h-32 w-full rounded-lg" />
            <Skeleton className="h-32 w-full rounded-lg" />
            <Skeleton className="h-32 w-full rounded-lg" />
          </div>
        ) : insights.length === 0 ? (
          <div className="rounded-lg border border-border bg-sunken/40 p-3.5">
            <p className="text-body-sm text-muted-foreground">
              No alerts or high-signal insights yet. Publish an event and gather bookings to unlock
              sales, timing and customer trends.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {insights.slice(0, 6).map((insight) => {
              const cfg = SEVERITY_CONFIG[insight.severity];
              return (
                <article
                  key={insight.id}
                  className="flex h-full min-w-0 flex-col justify-between gap-3 rounded-lg border border-border bg-sunken/50 p-3.5"
                >
                  <div className="flex min-w-0 flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        {cfg.icon}
                        <StatusPill tone={cfg.tone}>{cfg.label}</StatusPill>
                      </span>
                      <span className="truncate text-caption font-semibold tabular-nums text-foreground">
                        {insight.metric}
                      </span>
                    </div>
                    <h3 className="line-clamp-2 text-body-sm font-semibold text-foreground">
                      {insight.title}
                    </h3>
                    <p className="line-clamp-3 text-caption text-muted-foreground">
                      {insight.explanation}
                    </p>
                  </div>

                  <Link
                    href={insight.href}
                    className="inline-flex items-center gap-1 self-start text-caption font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {insight.actionLabel}
                    <ArrowRight className="size-3 shrink-0" aria-hidden />
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </Panel>
  );
}
