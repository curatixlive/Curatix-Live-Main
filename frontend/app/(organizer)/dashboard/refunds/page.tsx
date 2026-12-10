import * as React from 'react';
import type { Metadata } from 'next';
import { RefundsAndPayouts } from '@/components/organizer/refunds-and-payouts';

export const metadata: Metadata = { title: 'Refunds & Payouts' };

/**
 * Refunds and payouts, one page, switched with `?view=payouts`.
 * `/dashboard/payouts` redirects here. Requests come first on the refunds half
 * because they are the only thing on it waiting on the organiser; completed
 * refunds are a ledger. `useSearchParams` needs the Suspense boundary.
 */
export default function OrganizerRefundsPage() {
  return (
    <React.Suspense fallback={null}>
      <RefundsAndPayouts />
    </React.Suspense>
  );
}
