import * as React from 'react';
import Link from 'next/link';
import { Headset } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Where leads, quotes and a pipeline used to be.
 *
 * Hire a Band is admin-mediated now: a customer's request goes only to the
 * Curatix team, who contact the customer and, where it fits, the act itself.
 * There is nothing for an act to answer on this platform, so the studio says
 * so plainly instead of showing an inbox that can never fill.
 */
export function RequestsNote({ performerId }: { performerId: string }) {
  return (
    <section
      aria-labelledby="requests-note-title"
      className="flex flex-col items-start gap-4 rounded-xl border border-border bg-surface p-card shadow-sm sm:p-card-lg"
    >
      <span
        className="inline-flex size-11 items-center justify-center rounded-full bg-muted"
        aria-hidden
      >
        <Headset className="size-5 text-muted-foreground" />
      </span>
      <div className="flex max-w-prose flex-col gap-2">
        <h1 id="requests-note-title" className="text-h3">
          Requests are handled by the Curatix team
        </h1>
        <p className="text-body-sm text-muted-foreground">
          When a customer asks to hire an act, the request goes to us, not to a list you answer.
          If it fits you, the Curatix team will contact you directly to talk dates, price and
          details. There is nothing you need to quote or accept here.
        </p>
        <p className="text-body-sm text-muted-foreground">
          The best way to be suggested is a complete profile with good photos, so keep yours up to
          date.
        </p>
      </div>
      <Button asChild variant="outline">
        <Link href={`/studio/${performerId}/profile`}>Open your profile</Link>
      </Button>
    </section>
  );
}
