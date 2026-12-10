import type { TicketTier } from '@/lib/api/types';

/**
 * Who each ticket is for, held between the picker and the reserve.
 *
 * ── WHY THIS EXISTS ───────────────────────────────────────────────────────
 *
 * An organiser can mark a tier "require phone number" / "ask for attendee
 * details for every person" (`buyer_info_config`), and `create_booking` REFUSES
 * the reserve without them (`invalid_booking_items`). Nothing on the buyer's
 * side ever asked, so those tiers could not be bought at all — the customer saw
 * "Those tickets just went", which was both a dead end and the wrong sentence.
 *
 * The reserve fires on MOUNT of the review screen, so — exactly like the
 * organiser's questionnaire (`answers.ts`) — the details are collected on the
 * picker and carried across the navigation in `sessionStorage`. The server
 * re-validates all of it; this is a convenience, never the gate.
 */

const KEY = 'ee-booking-attendees';

export type AttendeeDetail = { name: string; phone: string };
/** `{ tierId: [one entry per person asked about] }` for one event. */
export type EventAttendees = Record<string, AttendeeDetail[]>;
type Store = Record<string, EventAttendees>;

function read(): Store {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function write(store: Store): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Private mode or quota: the server refuses the booking and says why.
  }
}

export function attendeesFor(eventId: string): EventAttendees {
  const stored = read()[eventId];
  return stored && typeof stored === 'object' ? stored : {};
}

export function saveAttendees(eventId: string, value: EventAttendees): void {
  const store = read();
  store[eventId] = value;
  write(store);
}

export function clearAttendees(eventId: string): void {
  const store = read();
  delete store[eventId];
  write(store);
}

/**
 * How many people a line must name — mirrors `BookingService`: nothing unless
 * the tier requires a name or phone, then one per ticket when `per_person`,
 * otherwise a single contact for the whole line.
 */
export function attendeeSlots(tier: TicketTier | undefined, quantity: number): number {
  const cfg = tier?.buyer_info_config;
  if (!cfg || (!cfg.require_name && !cfg.require_phone) || quantity < 1) return 0;
  return cfg.per_person ? quantity : 1;
}

/** Whether one person's entry satisfies what the tier asks for. */
export function attendeeComplete(tier: TicketTier, detail: AttendeeDetail | undefined): boolean {
  const cfg = tier.buyer_info_config;
  if (!cfg) return true;
  if (cfg.require_name && !detail?.name.trim()) return false;
  if (cfg.require_phone && !detail?.phone.trim()) return false;
  return true;
}

/** True while any required person is still unnamed. */
export function attendeesMissing(
  lines: { tierId: string; quantity: number }[],
  tiers: TicketTier[],
  details: EventAttendees,
): boolean {
  return lines.some((line) => {
    const tier = tiers.find((t) => t.id === line.tierId);
    if (!tier) return false;
    const slots = attendeeSlots(tier, line.quantity);
    for (let i = 0; i < slots; i += 1) {
      if (!attendeeComplete(tier, details[line.tierId]?.[i])) return true;
    }
    return false;
  });
}

/** The `attendee_details` array for one line, trimmed to the people asked about. */
export function attendeeDetailsFor(
  tier: TicketTier | undefined,
  quantity: number,
  details: EventAttendees,
): AttendeeDetail[] {
  if (!tier) return [];
  const slots = attendeeSlots(tier, quantity);
  return Array.from({ length: slots }, (_, i) => {
    const entry = details[tier.id]?.[i];
    return { name: entry?.name.trim() ?? '', phone: entry?.phone.trim() ?? '' };
  });
}
