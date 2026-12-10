'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { SegmentedControl } from '@/components/ui';
import { Payouts } from './payouts';
import { RefundRequestQueue } from './refund-requests';
import { Refunds } from './refunds';
import { Skeleton } from './primitives';

/**
 * Refunds and payouts, one tab.
 *
 * Both are about money leaving an event's takings, one half to customers and the
 * other to the organiser, so they live together with a small sliding switch at
 * the top right. The choice is in the URL (`?view=payouts`) so a link to either
 * half survives a reload, and the old `/dashboard/payouts` redirects into it.
 *
 * Refunds keep their own `?event_id=` filter, which is why the param is shared
 * and only `view` is touched when switching.
 */
type View = 'refunds' | 'payouts';

export function RefundsAndPayouts() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const view: View = search.get('view') === 'payouts' ? 'payouts' : 'refunds';

  const choose = (next: string) => {
    const params = new URLSearchParams(search.toString());
    if (next === 'payouts') params.set('view', 'payouts');
    else params.delete('view');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  return (
    <div className="flex flex-col gap-block">
      <div className="flex justify-end">
        <SegmentedControl
          aria-label="Refunds or payouts"
          size="sm"
          value={view}
          onValueChange={choose}
          options={[
            { value: 'refunds', label: 'Refunds' },
            { value: 'payouts', label: 'Payouts' },
          ]}
        />
      </div>

      {view === 'payouts' ? (
        <Payouts />
      ) : (
        <div className="flex flex-col gap-section">
          <section className="flex flex-col gap-4">
            <SectionHeader
              title="Refund requests"
              body="Customers asking for their money back. Nothing is refunded until you decide, and they are emailed either way."
            />
            <RefundRequestQueue scope="organizer" />
          </section>

          <section className="flex flex-col gap-4">
            <SectionHeader
              title="Completed refunds"
              body="Money that has already gone back. Every row here is a payment the provider confirmed was reversed."
            />
            <React.Suspense fallback={<Fallback />}>
              <Refunds />
            </React.Suspense>
          </section>
        </div>
      )}
    </div>
  );
}

function SectionHeader({ title, body }: { title: string; body: string }) {
  return (
    <header className="flex flex-col gap-1.5">
      <div className="flex flex-col gap-1.5 sm:gap-2">
        <span className="h-0.5 w-8 rounded-full bg-foreground sm:w-10" aria-hidden />
        <h2 className="text-h4">{title}</h2>
      </div>
      <p className="max-w-2xl text-body-sm text-muted-foreground">{body}</p>
    </header>
  );
}

function Fallback() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-80 w-full" />
      <span className="sr-only">Loading refunds…</span>
    </div>
  );
}
