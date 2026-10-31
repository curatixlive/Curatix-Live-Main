import * as React from 'react';
import Link from 'next/link';
import { Music4 } from 'lucide-react';
import type { Enquiry, EnquiryStatus, SuggestedBand } from '@/lib/api/enquiries';
import { cn } from '@/lib/utils/cn';

const TONE: Record<EnquiryStatus, string> = {
  new: 'bg-secondary text-secondary-foreground',
  in_progress: 'bg-secondary text-secondary-foreground',
  closed_won: 'bg-success-subtle text-success-subtle-foreground',
  closed_lost: 'bg-muted text-muted-foreground',
  cancelled: 'bg-muted text-muted-foreground',
};

/** The server's own label, so the page can never disagree with the desk. */
export function EnquiryStatusBadge({ enquiry }: { enquiry: Pick<Enquiry, 'status' | 'status_display'> }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-3 py-1 text-caption',
        TONE[enquiry.status] ?? 'bg-muted text-muted-foreground',
      )}
    >
      {enquiry.status_display}
    </span>
  );
}

/**
 * The bands the Curatix team proposes. A listed act links to its public
 * profile (`/hire/{id}`); a band that is not on Curatix is plain text.
 */
export function SuggestedBands({ bands }: { bands: SuggestedBand[] }) {
  if (bands.length === 0) return null;
  return (
    <section aria-labelledby="suggested-bands-title" className="flex flex-col gap-2">
      <h2 id="suggested-bands-title" className="text-body-sm font-semibold">
        Bands we suggest
      </h2>
      <ul className="flex flex-wrap gap-2">
        {bands.map((band, index) => {
          const body = (
            <>
              <Music4 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{band.name}</span>
            </>
          );
          const base =
            'inline-flex min-h-control max-w-full items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-body-sm';
          return (
            <li key={`${band.performer_id ?? 'free'}-${band.name}-${index}`} className="max-w-full">
              {band.performer_id ? (
                <Link
                  href={`/hire/${band.performer_id}`}
                  className={cn(
                    base,
                    'transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  )}
                >
                  {body}
                </Link>
              ) : (
                <span className={base}>{body}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The team's latest message. Absent, not empty, until one exists. */
export function TeamMessage({ message }: { message: string }) {
  if (!message.trim()) return null;
  return (
    <section
      aria-labelledby="team-message-title"
      className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4"
    >
      <h2 id="team-message-title" className="text-body-sm font-semibold">
        Message from the Curatix team
      </h2>
      <p className="whitespace-pre-line text-body-sm text-muted-foreground">{message}</p>
    </section>
  );
}
