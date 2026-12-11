'use client';

import { LineChart } from 'lucide-react';
import type { EventAnalytics } from '@/lib/api/organizer';
import { formatMoney } from '@/lib/discovery/format';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { cn } from '@/lib/utils/cn';
import { TrendLine } from '../charts';
import { CARD, CARD_PAD, Section, formatCount } from './parts';

export const TIMELINE_WINDOWS = [7, 14, 30, 90] as const;
export type TimelineWindow = (typeof TIMELINE_WINDOWS)[number];

/**
 * Revenue per IST day over a chosen window. Revenue here is money from payments
 * that are still paid: a refunded payment leaves the line, and refunds are
 * reported on their own, so the two figures are never netted twice.
 */
export function SalesTimeline({
  data,
  days,
  onDaysChange,
  loading,
}: {
  data: EventAnalytics;
  days: TimelineWindow;
  onDaysChange: (days: TimelineWindow) => void;
  loading?: boolean;
}) {
  return (
    <Section icon={LineChart} title="Sales Timeline">
      <div className={cn(CARD, CARD_PAD, 'flex flex-col gap-4')} aria-busy={loading}>
        <SegmentedControl
          aria-label="Sales timeline window"
          value={String(days)}
          onValueChange={(value) => onDaysChange(Number(value) as TimelineWindow)}
          options={TIMELINE_WINDOWS.map((window) => ({
            value: String(window),
            label: `${window}d`,
          }))}
        />
        <TrendLine
          points={data.sales_timeline}
          label={`Revenue, last ${days} days`}
          format={(value) => formatMoney(value)}
        />
        <p className="text-caption text-muted-foreground">
          Revenue excludes refunded payments ({formatCount(data.refunded_count)} refunded,{' '}
          {formatMoney(data.refunded_minor)} returned). Days are Indian days.
        </p>
      </div>
    </Section>
  );
}
