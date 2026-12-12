'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { ActivityFeed } from '@/components/organizer/activity-feed';
import { Panel } from '@/components/organizer/primitives';

/**
 * Section L — Recent Activity
 *
 * Renders the latest 5 events cleanly inside an equal-height `Panel` matching
 * its sibling row height, with a direct link to the full `/dashboard/activity`
 * timeline.
 */
export function RecentActivityWidget() {
  return (
    <Panel
      title="Recent Activity"
      subtitle="Live stream of bookings, refunds, gate check-ins, payouts and publishing updates"
      actions={
        <Link
          href="/dashboard/activity"
          className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-primary underline-offset-4 hover:underline"
        >
          Full timeline
          <ArrowRight className="size-3" aria-hidden />
        </Link>
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col justify-between p-card">
        <ActivityFeed limit={5} />
      </div>
    </Panel>
  );
}
