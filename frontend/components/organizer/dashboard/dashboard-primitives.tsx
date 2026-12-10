'use client';

import * as React from 'react';
import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

/**
 * Shared sub-card tile inside dashboard widgets so every metric cell across
 * Velocity, Attendance, Finance, Audience, and Operations shares identical
 * padding, radius, label alignment, and row heights.
 */
export function DashboardMetricTile({
  label,
  value,
  subtext,
  icon,
  className,
}: {
  label: string;
  value: React.ReactNode;
  subtext?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex h-full min-w-0 flex-col justify-between gap-1.5 rounded-lg border border-border bg-sunken/40 p-3',
        className,
      )}
    >
      <dt className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
        {icon ? <span className="shrink-0 text-primary">{icon}</span> : null}
        <span className="min-w-0 truncate">{label}</span>
      </dt>
      <dd className="min-w-0 truncate text-h4 tabular-nums text-foreground">{value}</dd>
      {subtext ? (
        <span className="min-w-0 truncate text-caption text-muted-foreground">{subtext}</span>
      ) : null}
    </div>
  );
}

/** Consistent permission notice inside widgets gated by finance/analytics rights. */
export function DashboardPermissionNotice({
  permission,
  description,
}: {
  permission: 'Finance' | 'Analytics';
  description?: string;
}) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-border bg-sunken/50 p-3.5 text-body-sm text-muted-foreground">
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        {description ??
          `This section requires organisation owner access or the ${permission} co-host permission.`}
      </p>
    </div>
  );
}
