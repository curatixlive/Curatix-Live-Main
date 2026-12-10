'use client';

import * as React from 'react';
import { Input } from '@/components/ui';
import {
  attendeeComplete,
  attendeeSlots,
  type AttendeeDetail,
  type EventAttendees,
} from '@/lib/booking/attendees';
import { useBooking } from './booking-context';

/**
 * Who is coming — asked on the picker, for the tiers whose organiser asked.
 *
 * Renders NOTHING for the great majority of events (a tier with no
 * `buyer_info_config` requirement), never a heading over a void. When a tier
 * asks for one contact it says "Contact for …"; when it asks for every person it
 * lists "Ticket 1 … n". Nothing is marked wrong until Proceed is pressed.
 */
export function AttendeeDetails({
  details,
  onChange,
  showErrors,
}: {
  details: EventAttendees;
  onChange: (tierId: string, index: number, patch: Partial<AttendeeDetail>) => void;
  showErrors: boolean;
}) {
  const { selection, tiers } = useBooking();

  const groups = selection
    .map((line) => {
      const tier = tiers.find((t) => t.id === line.tierId);
      return tier ? { tier, slots: attendeeSlots(tier, line.quantity) } : null;
    })
    .filter((group): group is NonNullable<typeof group> => Boolean(group && group.slots > 0));

  if (!groups.length) return null;

  return (
    <section aria-labelledby="attendee-heading" className="flex flex-col gap-4">
      <h2
        id="attendee-heading"
        className="text-caption font-bold uppercase tracking-[0.2em] text-muted-foreground"
      >
        Who is coming
      </h2>
      {groups.map(({ tier, slots }) => {
        const cfg = tier.buyer_info_config!;
        return (
          <div
            key={tier.id}
            className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-card"
          >
            <p className="text-body-sm font-semibold text-foreground">
              {tier.name}
              <span className="font-normal text-muted-foreground">
                {cfg.per_person
                  ? ' — one set of details per ticket'
                  : ' — a contact for this order'}
              </span>
            </p>
            {Array.from({ length: slots }, (_, index) => {
              const entry = details[tier.id]?.[index];
              const wrong = showErrors && !attendeeComplete(tier, entry);
              const base = `attendee-${tier.id}-${index}`;
              return (
                <div key={index} className="grid gap-3 sm:grid-cols-2">
                  {cfg.require_name ? (
                    <label className="flex flex-col gap-1.5 text-body-sm font-medium text-foreground">
                      {cfg.per_person ? `Ticket ${index + 1} name` : 'Full name'}
                      <Input
                        id={`${base}-name`}
                        value={entry?.name ?? ''}
                        autoComplete="name"
                        aria-required
                        aria-invalid={wrong && !entry?.name.trim()}
                        onChange={(e) => onChange(tier.id, index, { name: e.target.value })}
                      />
                    </label>
                  ) : null}
                  {cfg.require_phone ? (
                    <label className="flex flex-col gap-1.5 text-body-sm font-medium text-foreground">
                      {cfg.per_person ? `Ticket ${index + 1} phone` : 'Phone number'}
                      <Input
                        id={`${base}-phone`}
                        value={entry?.phone ?? ''}
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder="+91 98765 43210"
                        aria-required
                        aria-invalid={wrong && !entry?.phone.trim()}
                        onChange={(e) => onChange(tier.id, index, { phone: e.target.value })}
                      />
                    </label>
                  ) : null}
                </div>
              );
            })}
          </div>
        );
      })}
      {showErrors ? (
        <p role="alert" className="text-body-sm font-medium text-foreground">
          Fill in the details above to continue.
        </p>
      ) : null}
    </section>
  );
}
