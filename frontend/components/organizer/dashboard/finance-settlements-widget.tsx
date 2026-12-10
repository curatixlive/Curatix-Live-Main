'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarCheck, Wallet } from 'lucide-react';
import { ErrorState, Panel, Skeleton, StatusPill } from '@/components/organizer/primitives';
import { formatMoney } from '@/lib/discovery/format';
import type { EventRow, OrganizerSettlement } from '@/lib/api/organizer';
import { summarizeSettlements } from '@/lib/organizer/dashboard-metrics';
import { useEventSettlement } from '@/lib/organizer/queries';
import { DashboardMetricTile, DashboardPermissionNotice } from './dashboard-primitives';

function formatShortDate(iso: string | null): string {
  if (!iso) return 'After event ends';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'After event ends';
  return new Date(ms).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Section K — Finance & Settlements
 *
 * Uses shared `DashboardMetricTile` cells to handle high-volume currency values
 * cleanly without breaking grid geometry, and strictly hides figures when
 * `!canViewFinance`.
 */
export function FinanceSettlementsWidget({
  settlements,
  selectedEvent,
  loading,
  error,
  onRetry,
  canViewFinance,
}: {
  settlements: readonly OrganizerSettlement[];
  selectedEvent: EventRow | null;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  canViewFinance: boolean;
}) {
  const eventSettlement = useEventSettlement(
    canViewFinance && selectedEvent ? selectedEvent.id : null,
  );

  const scopedRows = React.useMemo(() => {
    if (!selectedEvent) return settlements;
    if (eventSettlement.data) return [eventSettlement.data];
    return settlements.filter((s) => s.event_id === selectedEvent.id);
  }, [selectedEvent, eventSettlement.data, settlements]);

  const summary = React.useMemo(() => summarizeSettlements(scopedRows), [scopedRows]);

  const is404NoSettlement =
    Boolean(selectedEvent) && eventSettlement.isError && scopedRows.length === 0;

  return (
    <Panel
      title="Finance & Settlements"
      subtitle={
        selectedEvent
          ? `${selectedEvent.title} · settlement reconciliation`
          : 'Reconciled settlement totals across your events'
      }
      actions={
        canViewFinance ? (
          <Link
            href="/dashboard/payouts"
            className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-primary underline-offset-4 hover:underline"
          >
            Payouts
            <ArrowRight className="size-3" aria-hidden />
          </Link>
        ) : null
      }
      className="h-full"
    >
      <div className="flex flex-1 flex-col justify-between gap-4 p-card">
        {!canViewFinance ? (
          <DashboardPermissionNotice permission="Finance" />
        ) : error && !selectedEvent ? (
          <ErrorState message="Could not load settlement details." onRetry={onRetry} />
        ) : loading || (Boolean(selectedEvent) && eventSettlement.isPending) ? (
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : is404NoSettlement || scopedRows.length === 0 ? (
          <div className="rounded-lg border border-border bg-sunken/40 p-3.5 text-body-sm text-muted-foreground">
            No settlement record yet. Settlements are generated automatically once an event
            receives paid bookings.
          </div>
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
              <DashboardMetricTile
                label="Settled Gross"
                value={formatMoney(summary.grossTotal)}
                subtext="Before fees & refunds"
              />

              <DashboardMetricTile
                label="Platform Fees"
                value={`−${formatMoney(summary.platformFeeTotal)}`}
                subtext="Platform + gateway combined"
              />

              <DashboardMetricTile
                label="Refund Deductions"
                value={summary.refundsTotal > 0 ? `−${formatMoney(summary.refundsTotal)}` : '₹0'}
                subtext="Reversed payments"
              />

              <DashboardMetricTile
                icon={<Wallet className="size-3.5" aria-hidden />}
                label="Net Settlement"
                value={formatMoney(summary.netTotal)}
                subtext={`${summary.paidCount + summary.pendingCount + summary.failedCount} settlement(s)`}
              />
            </dl>

            <div className="flex flex-col gap-2 rounded-lg border border-border bg-sunken/40 p-3 text-body-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">Pending payout</span>
                <div className="flex items-center gap-2">
                  {summary.failedCount > 0 ? (
                    <StatusPill tone="danger">{summary.failedCount} failed</StatusPill>
                  ) : null}
                  <strong className="tabular-nums text-foreground">
                    {formatMoney(summary.pendingPayoutTotal)}
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">Already paid out</span>
                <strong className="tabular-nums text-success-subtle-foreground">
                  {formatMoney(summary.paidOutTotal)}
                </strong>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-caption">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <CalendarCheck className="size-3.5 shrink-0 text-primary" aria-hidden />
                  Next settlement release
                </span>
                <strong className="text-foreground">
                  {summary.pendingPayoutTotal > 0
                    ? formatShortDate(summary.nextReleaseAt)
                    : 'No pending payout'}
                </strong>
              </div>
            </div>

            <p className="text-caption text-muted-foreground">
              Net settlement deducts bundled platform/gateway fees and refunds, recomputed
              authoritatively at payout release.
            </p>
          </>
        )}
      </div>
    </Panel>
  );
}
