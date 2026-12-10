import type { EventSlot } from '@/lib/api/event-content';
import type { BuyerInfoConfig, TicketAccessScope, TicketKind } from '@/lib/api/types';

export type { BuyerInfoConfig, TicketAccessScope, TicketKind };

export type DraftGroupOption = {
  id: string;
  people: string;
  price: string;
  quantity: string;
};

export type TicketKindMeta = {
  value: TicketKind;
  label: string;
  defaultName: string;
  defaultIncluded: string;
};

export const TICKET_KINDS: readonly TicketKindMeta[] = [
  {
    value: 'early_bird',
    label: 'Early Bird',
    defaultName: 'Early Bird',
    defaultIncluded: 'Limited early release access',
  },
  {
    value: 'general',
    label: 'General Admission',
    defaultName: 'General Admission',
    defaultIncluded: 'Standard entry to the event',
  },
  {
    value: 'vip',
    label: 'VIP',
    defaultName: 'VIP',
    defaultIncluded: 'Priority entry and VIP lounge access',
  },
  {
    value: 'group_pass',
    label: 'Group Pass',
    defaultName: 'Group Pass',
    defaultIncluded: 'Bundled entry for multiple attendees',
  },
  {
    value: 'free_entry',
    label: 'Free Entry',
    defaultName: 'Free Entry',
    defaultIncluded: 'Complimentary RSVP admission',
  },
  {
    value: 'custom',
    label: 'Custom',
    defaultName: '',
    defaultIncluded: '',
  },
];

export function defaultBuyerInfoConfig(): BuyerInfoConfig {
  return {
    per_person: false,
    require_name: false,
    require_phone: false,
  };
}

export function newGroupOption(index = 0): DraftGroupOption {
  const suffix =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : `${index}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id: `grp-${suffix}`,
    people: '2',
    price: '',
    quantity: '',
  };
}

function rupeesToMinor(rupees: string): number {
  const parsed = Number(rupees);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

/**
 * Group option attendee capacity: `people * groupTicketsAvailable`.
 */
export function groupOptionAttendeeCapacity(option: DraftGroupOption): number {
  const people = Number(option.people);
  const qty = Number(option.quantity);
  if (!Number.isInteger(people) || people < 1) return 0;
  if (!Number.isInteger(qty) || qty < 1) return 0;
  return people * qty;
}

/**
 * Total group bookings available across all options in a Group Pass tier.
 */
export function groupBookingCapacity(options: readonly DraftGroupOption[]): number {
  return options.reduce((sum, opt) => {
    const qty = Number(opt.quantity);
    return Number.isInteger(qty) && qty >= 1 ? sum + qty : sum;
  }, 0);
}

/**
 * Total attendee capacity across all options in a Group Pass tier.
 */
export function groupAttendeeCapacity(options: readonly DraftGroupOption[]): number {
  return options.reduce((sum, opt) => sum + groupOptionAttendeeCapacity(opt), 0);
}

/**
 * Gross potential (minor units) for a Group Pass:
 * `sum(groupPrice * availableGroupBookings)`. Never multiplies by people count.
 */
export function groupGrossPotentialMinor(options: readonly DraftGroupOption[]): number {
  return options.reduce((sum, opt) => {
    const qty = Number(opt.quantity);
    if (opt.price.trim() === '' || !Number.isInteger(qty) || qty < 1) return sum;
    return sum + rupeesToMinor(opt.price) * qty;
  }, 0);
}

export function tierBookingCapacity(tier: {
  ticketKind?: TicketKind;
  quantity: string;
  groupOptions?: readonly DraftGroupOption[];
}): number {
  if (tier.ticketKind === 'group_pass') {
    return groupBookingCapacity(tier.groupOptions ?? []);
  }
  const qty = Number(tier.quantity);
  return Number.isInteger(qty) && qty >= 1 ? qty : 0;
}

export function tierAttendeeCapacity(tier: {
  ticketKind?: TicketKind;
  quantity: string;
  groupOptions?: readonly DraftGroupOption[];
}): number {
  if (tier.ticketKind === 'group_pass') {
    return groupAttendeeCapacity(tier.groupOptions ?? []);
  }
  const qty = Number(tier.quantity);
  return Number.isInteger(qty) && qty >= 1 ? qty : 0;
}

export function tierGrossPotentialMinor(tier: {
  ticketKind?: TicketKind;
  price: string;
  quantity: string;
  groupOptions?: readonly DraftGroupOption[];
}): number {
  if (tier.ticketKind === 'group_pass') {
    return groupGrossPotentialMinor(tier.groupOptions ?? []);
  }
  if (tier.ticketKind === 'free_entry') return 0;
  const qty = Number(tier.quantity);
  if (tier.price.trim() === '' || !Number.isInteger(qty) || qty < 1) return 0;
  return rupeesToMinor(tier.price) * qty;
}

export function groupOptionIssues(
  tierName: string,
  options: readonly DraftGroupOption[],
): string[] {
  const where = tierName.trim() || 'Group Pass';
  if (options.length === 0) {
    return [`${where}: add at least one group option.`];
  }
  const problems: string[] = [];
  options.forEach((opt, idx) => {
    const label = `Group option ${idx + 1}`;
    const people = Number(opt.people);
    if (!opt.people.trim() || !Number.isInteger(people) || people < 1) {
      problems.push(`${where}: ${label} needs at least 1 person per group.`);
    }
    const price = Number(opt.price);
    if (opt.price.trim() === '' || Number.isNaN(price) || price < 0) {
      problems.push(`${where}: ${label} needs a valid ticket price (₹0 or above).`);
    }
    const qty = Number(opt.quantity);
    if (!opt.quantity.trim() || !Number.isInteger(qty) || qty < 1) {
      problems.push(`${where}: ${label} needs at least 1 group ticket available.`);
    }
  });
  return problems;
}

function slotCalendarDate(slot: EventSlot): string {
  if (slot.event_date && /^\d{4}-\d{2}-\d{2}$/.test(slot.event_date)) {
    return slot.event_date;
  }
  const d = new Date(slot.starts_at);
  if (Number.isNaN(d.valueOf())) return slot.starts_at.slice(0, 10);
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function scheduleDatesWithFallback(
  configuredDates: readonly string[],
  sessions: readonly EventSlot[],
  fallbackStartAt?: string,
): string[] {
  const set = new Set<string>(configuredDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  for (const session of sessions) {
    const day = slotCalendarDate(session);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) set.add(day);
  }
  if (set.size === 0 && fallbackStartAt && /^\d{4}-\d{2}-\d{2}/.test(fallbackStartAt)) {
    set.add(fallbackStartAt.slice(0, 10));
  }
  return Array.from(set).sort();
}

export function sessionsGroupedByDate(
  dates: readonly string[],
  sessions: readonly EventSlot[],
): Array<{ date: string; sessions: EventSlot[] }> {
  const active = sessions.filter((s) => s.is_active);
  const byDate = new Map<string, EventSlot[]>();
  for (const d of dates) byDate.set(d, []);
  for (const session of active) {
    const day = slotCalendarDate(session);
    if (!byDate.has(day)) byDate.set(day, []);
    byDate.get(day)?.push(session);
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({
      date,
      sessions: list.sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
    }));
}

export type BuyerAccessSummary = {
  validDates: number;
  includedSessions: number;
  entitlementText: string;
};

export function computeBuyerAccessSummary(
  tier: {
    accessScope?: TicketAccessScope;
    selectedDates?: readonly string[];
    selectedSlotIds?: readonly string[];
  },
  scheduleDates: readonly string[],
  sessions: readonly EventSlot[],
): BuyerAccessSummary {
  const scope = tier.accessScope ?? 'all_dates';
  const selDates = tier.selectedDates ?? [];
  const selSlots = tier.selectedSlotIds ?? [];
  const allDates = scheduleDatesWithFallback(scheduleDates, sessions);
  const activeSessions = sessions.filter((s) => s.is_active);
  const effectiveSessions = activeSessions.length > 0 ? activeSessions : [];

  if (scope === 'selected_dates') {
    const validSet = new Set(selDates.filter((d) => allDates.includes(d)));
    const matchingSessions = effectiveSessions.filter((s) => validSet.has(slotCalendarDate(s)));
    return {
      validDates: validSet.size,
      includedSessions: matchingSessions.length > 0 ? matchingSessions.length : validSet.size,
      entitlementText:
        validSet.size === 0
          ? 'Select one or more event dates above.'
          : 'All scheduled sessions on the selected dates are included.',
    };
  }

  if (scope === 'selected_sessions') {
    const activeMap = new Map(effectiveSessions.map((s) => [s.id, s]));
    const chosen = selSlots
      .map((id) => activeMap.get(id))
      .filter((s): s is EventSlot => Boolean(s));
    const distinctDates = new Set(chosen.map((s) => slotCalendarDate(s)));
    return {
      validDates: distinctDates.size,
      includedSessions: chosen.length,
      entitlementText:
        chosen.length === 0
          ? 'Select one or more individual sessions above.'
          : 'Only the selected sessions are included.',
    };
  }

  return {
    validDates: allDates.length,
    includedSessions: effectiveSessions.length > 0 ? effectiveSessions.length : allDates.length,
    entitlementText: 'Every selected date and session is included in the ticket entitlement.',
  };
}
