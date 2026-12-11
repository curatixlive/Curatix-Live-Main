/**
 * The event draft: what the Studio edits, and how it maps to the API.
 *
 * ── WHAT THE BACKEND ACTUALLY STORES ──────────────────────────────────────
 *
 * `POST /events` takes `organization_id`, `title`, `description`, `venue`,
 * `city`, `starts_at`, `ends_at` and a `poster` file. `PATCH /events/{id}`
 * takes those plus the seven content fields (`short_description`,
 * `duration_minutes`, `language`, `age_restriction`, `accessibility_notes`,
 * `seo_title`, `seo_description`). Both also take `place_id`, `latitude` and
 * `longitude` — which Google place the venue is, and where its pin goes. Those
 * three are written together by the venue picker and cleared together, and the
 * serializer refuses HALF a coordinate pair (`_validate_coordinate_pair`), so
 * the mapping below never sends one without the other. Gallery images, FAQs and
 * the running order are their own endpoints under `/events/{id}/…` and are
 * edited directly against the server rather than held in this draft — see below.
 *
 * So this model has exactly those fields and no others. The brief asked for a
 * good many more — category, tags, street address, state, country, pin code,
 * venue capacity, timezone, doors-open time, recurrence, per-tier
 * descriptions, perks, visibility and refundability, and nine kinds of policy
 * text. **None of those columns exist.** Collecting them into a form that then
 * discards them on save is worse than not offering them: the organizer would
 * believe their refund policy was published when nothing had been stored, and
 * would find out from an attendee.
 *
 * Each omission is listed in `frontend/BACKLOG.md` against the migration it
 * needs. Two are cheap and would unlock a lot (`Event.category`, a policies
 * JSON blob); the rest are a venues module.
 *
 * ── WHY MEDIA, FAQS AND THE RUNNING ORDER ARE NOT IN THE DRAFT ────────────
 *
 * They are collections with their own create/delete endpoints, keyed on an
 * event that must already exist. Mirroring them into this local-first draft
 * would mean inventing a reconciliation ("which of these five FAQs are new?")
 * for no benefit — an organizer reaches those steps after the draft has saved.
 * They are edited server-side, with TanStack Query as the cache, and the steps
 * say plainly that they unlock once the draft exists.
 *
 * ── WHAT IS DERIVED RATHER THAN STORED ────────────────────────────────────
 *
 * The SEO preview is real — it renders what `lib/seo/metadata.ts` will
 * actually emit for this event, falling back from `seo_title` to `title`
 * exactly as the server-rendered page does. There is deliberately NO slug
 * preview: the public route is `/events/{uuid}` (see `app/(site)/events/[id]`),
 * so a slug would be a picture of a URL that will never exist.
 */

import { eventIsOver } from '@/lib/organizer/event-timing';
import type {
  CreateEventInput,
  CreateTicketTypeInput,
  SalePhaseInput,
  UpdateEventInput,
} from '@/lib/api/organizer-writes';
import type { EventSlot } from '@/lib/api/event-content';
import type {
  BuyerInfoConfig,
  EventDetail,
  TicketAccessScope,
  TicketKind,
  TicketTier,
} from '@/lib/api/types';
import {
  draftScheduleToConfig,
  emptyScheduleState,
  normalizeScheduleSessions,
  scheduleConfigToDraft,
  validateScheduleStep,
  type DraftSchedule,
} from './schedule';
import {
  defaultBuyerInfoConfig,
  groupAttendeeCapacity,
  groupOptionIssues,
  scheduleDatesWithFallback,
  tierAttendeeCapacity,
  tierBookingCapacity,
  tierGrossPotentialMinor,
  type DraftGroupOption,
} from './tickets';
// A VALUE import, unlike everything else here, and safe: `lib/events/taxonomy`
// is pure data with no imports of its own (asserted by the backend's
// `test_taxonomy.py`), so this module stays framework-free.
import { MIN_TAGS_TO_PUBLISH } from '@/lib/events/taxonomy';

/**
 * One step of a tier's pricing schedule, as edited.
 *
 * There is deliberately no `serverId`: the write replaces the whole schedule by
 * array order (see `SalePhaseInput`), so a phase has no identity to preserve
 * across a save and pretending otherwise would invite a per-phase patch the API
 * does not offer.
 */
export type DraftPhase = {
  /** Client-side only — React's list key and the remove button's handle. */
  key: string;
  name: string;
  /** MAJOR units (rupees) while editing, exactly like the tier's own price. */
  price: string;
  /** `datetime-local`. Blank means the phase is bounded by seats alone. */
  endsAt: string;
  /** CUMULATIVE sold-or-held threshold — the first N seats of the TIER, not N
   *  seats allocated to this phase. Blank means bounded by the deadline alone. */
  quantity: string;
};

export type DraftGroupBand = {
  /** Client-side list handle. Bands have no server identity — the whole list
   *  is replaced on every write, exactly like the phase schedule. */
  key: string;
  /**
   * HOW MANY PEOPLE the group price is for. At least 2; 1 would just be the
   * face price. MAJOR units are not involved — this is a count.
   *
   * Still `minQuantity` in the payload, because that is what it MEANS to the
   * pricing engine: the band applies from this order size upward. The form
   * says "People" because that is what an organizer is thinking about.
   */
  minQuantity: string;
  /**
   * THE TOTAL FOR THE GROUP, in MAJOR units while editing.
   *
   * ── THE FIELD CHANGED; THE STORAGE DID NOT ──────────────────────────────
   *
   * The organizer used to type a per-ticket price, which meant working out
   * "₹1,600 for four" ÷ 4 in their head before they could fill in the form.
   * They type the total now and `toGroupBandInput` divides.
   *
   * The money path still stores and charges a PER-UNIT price, because
   * `BookingItem` carries one `unit_price_minor` for its whole quantity and
   * every consumer — the fee, the Route split, refunds, settlement — reads
   * that identity. Changing what is STORED would have been a different
   * project; changing what is TYPED was the ask.
   *
   * The consequence, which the form states rather than hides: the total holds
   * at exactly this size. An order of five pays five times the derived
   * per-ticket price, not this total. A true fixed-price bundle is a
   * different product — see BACKLOG.
   */
  totalPrice: string;
  /** The organizer's own name for it — "Couples", "Family". Display only; it
   *  can never influence the charge. */
  description: string;
};

export type DraftTier = {
  /** Client-side id. Becomes the server's id once the tier is created. */
  key: string;
  /** Set once this tier exists on the server. */
  serverId?: string;
  /** Optimistic-lock version, present only for server-backed tiers. */
  version?: number;
  /**
   * Seats sold or held against this tier when it was loaded. Absent means none:
   * a tier created in this session has nothing against it. It decides whether
   * the Delete control is offered — the server is the authority, this only stops
   * the form offering a control whose every press would be refused.
   */
  committed?: number;
  name: string;
  ticketKind?: TicketKind;
  /**
   * What this tier IS, in the organiser's words ("What's included?").
   */
  description: string;
  /** Longer description under Additional ticket settings. */
  extendedDescription?: string;
  /** What is INCLUDED. Blank entries are dropped at the boundary, not here:
   *  an organiser mid-typing must not have a row vanish under them. */
  perks: string[];
  /**
   * The session this tier sells, or `''` for an event that runs once.
   */
  slotId?: string;
  /** MAJOR units (rupees) while editing — converted at the boundary. Editing
   *  in paise means an organizer types 49900 and means ₹499. */
  price: string;
  quantity: string;
  minPerOrder?: string;
  maxPerOrder: string;
  saleAvailability?: 'immediate' | 'scheduled';
  saleStart: string;
  saleEnd: string;
  /**
   * PRE-SALE: early access from this moment until `saleStart`, for people with
   * the event's access code, followers and past attendees. `''` means none.
   */
  presaleStart: string;
  /** Access entitlement: all event dates, selected dates, or selected sessions. */
  accessScope?: TicketAccessScope;
  selectedDates?: string[];
  selectedSlotIds?: string[];
  /** Group Pass options (people, price per group booking, bookings available). */
  groupOptions?: DraftGroupOption[];
  /** Additional attendee collection flags at checkout. */
  buyerInfo?: BuyerInfoConfig;
  /**
   * SELF-DECLARED GENDER PRICES, MAJOR units while editing. `''` means no price
   * for that gender (the buyer who picks it pays the normal price).
   */
  genderMale: string;
  genderFemale: string;
  /**
   * GROUP PRICES, smallest group first. Empty means "one price whatever the
   * order size", which is nearly every tier.
   *
   * MAJOR units while editing, like `price` above — an organiser types 400 and
   * means ₹400. Converted at the boundary by `toGroupBandInput`.
   */
  groupBands: DraftGroupBand[];
  /** The sale-phase schedule, in position order. Empty means "one price". */
  phases: DraftPhase[];
};

/** A promo code waiting for its event to be saved. `value` is a whole percent
 *  for `percent` and MINOR UNITS (paise) for `fixed`, exactly as the API takes
 *  it. */
export type PendingCoupon = {
  code: string;
  kind: 'percent' | 'fixed';
  value: number;
  max_redemptions: number | null;
};

export type Draft = {
  /** Set once `POST /events` has run. Null while the draft is local-only. */
  eventId: string | null;
  /** Optimistic-lock version from the last server response. */
  version: number;
  organizationId: string;
  title: string;
  description: string;
  venue: string;
  city: string;
  /** The full street address, beside `venue` (the place's name). Optional. */
  address: string;
  state: string;
  /** Booking needs the access code, or following / having attended the organiser. */
  inviteOnly: boolean;
  /** Also tell the waiting list on WhatsApp (Rs 1 a message, taken from the payout). */
  waitlistWhatsapp: boolean;
  /** Shared with invitees and unlocks pre-sale tiers; `''` means none. */
  accessCode: string;
  /** Optional; free text because postcodes differ by country. */
  postalCode: string;
  /**
   * Which browse tile this event appears under. `''` means uncategorised,
   * which is a real state — an organiser who has not chosen yet, and an event
   * that simply is not one of the eight.
   *
   * The column and the browse filter shipped before this control did, so
   * every event created in between is uncategorised and appears under no tile.
   * That is the half-finished version of "ship the column before the control",
   * and this is the other half.
   */
  category: string;
  /**
   * The organizer's OWN category, by id, when they typed one instead of
   * picking a tile.
   *
   * BESIDE `category`, never instead of it. `category` is the closed browse
   * taxonomy the landing pages and the illustration set are built from; this
   * is a row on their organization that never reaches a browse filter.
   *
   * Created on the server the moment it is typed (the endpoint is idempotent
   * on the label, so re-typing one returns the row they already have), which
   * is why this holds an ID rather than the text: `Event.custom_category` is a
   * foreign key, so renaming the category later follows every event carrying
   * it.
   */
  customCategoryId: string;
  /**
   * Sessions typed before the event existed. Flushed and emptied on first
   * save — see `PendingSlot`.
   */
  pendingSlots: PendingSlot[];
  /** Running-order entries typed before the event existed. */
  pendingTimeline: PendingTimelineEntry[];
  /**
   * FAQs typed before the event existed, or carried in from a clone.
   *
   * Staged for the same reason as the two above — `POST /events/{id}/faqs`
   * needs an id — and it is what lets a CLONE bring the source's FAQs with it
   * without a server-side copy. A prefill that dropped them would be the
   * version of cloning that looks like it worked.
   */
  pendingFaqs: PendingFaq[];
  pendingQuestions: PendingQuestion[];
  /**
   * The lineup, as an ORDERED list of roster ids.
   *
   * Held here only while there is no event to PUT it to. Once flushed it is
   * emptied and the picker reads the server's own answer, which is the source
   * of truth — keeping a second copy in the draft is how the two disagree.
   */
  crewIds: string[];
  /**
   * The label, kept beside the id PURELY so the input can render it.
   *
   * Not sent anywhere and not the source of truth — the row is. It exists
   * because `custom_category` is absent from the event RESPONSE serializers,
   * so on reopening a saved event there is nothing to rehydrate the text
   * from; see the note on `toPatchInput`.
   */
  customCategoryLabel: string;
  /**
   * Google's id for the venue, or `''` when it was typed freehand.
   *
   * Non-empty means the coordinates below are GOOGLE'S for that place. Placing
   * the pin by hand clears it, which keeps that one invariant true — see
   * `VenueStep`, where both halves are written.
   */
  placeId: string;
  /** The pin. Null — never 0 — when there is no pin: (0, 0) is a real place in
   *  the Atlantic, and the event page renders a map only when both are set.
   *  Rounded to 7dp by whoever writes them, matching the column. */
  latitude: number | null;
  longitude: number | null;
  /** `datetime-local` strings, i.e. local wall time with no zone. */
  startsAt: string;
  endsAt: string;
  schedule: DraftSchedule;
  posterUrl: string;
  /* Content fields — all optional, all blank-able. */
  shortDescription: string;
  /** Kept as a string because that is what a number input yields; "" means
   *  "not stated" and maps to `null`, never to 0. */
  durationMinutes: string;
  language: string;
  ageRestriction: string;
  accessibilityNotes: string;
  /**
   * The organiser's own rules — entry conditions, prohibited items, refund
   * terms.
   *
   * Held on the LOCAL draft, unlike FAQs and the running order which are
   * server-backed collections with their own endpoints. `policies` is a
   * column on the event, written by the same PATCH as every other field
   * here, so it saves before the draft exists on the server and needs no
   * "unlocks once saved" panel.
   */
  policies: DraftPolicy[];
  /**
   * The three bullet lists. Plain string arrays, unlike `policies` above,
   * because the content is single scannable points rather than named rules
   * with a paragraph under each.
   *
   * They carry no `key`: a policy row needs one because it holds two inputs
   * and re-orders, where these are a flat list rendered by index. Adding one
   * would be state to keep in step for nothing.
   */
  highlightsIncluded: string[];
  highlightsExcluded: string[];
  guidelines: string[];
  /** Slug from `lib/events/taxonomy.ts`, or `''` for "not said". */
  eventType: string;
  /** Closed vocabulary, max `MAX_TAGS`. */
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  tiers: DraftTier[];
  /**
   * Promo codes typed BEFORE the event exists. A coupon is created with an
   * `event_id`, so these wait here (and in local storage with the rest of the
   * draft) and the wizard creates them the moment the first save gives the
   * event an id. Never sent with the event itself.
   */
  pendingCoupons: PendingCoupon[];
};

export type DraftPolicy = {
  /** Client-side only — these have no server identity, so the list is written
   *  wholesale and this exists purely to key the React rows. */
  key: string;
  title: string;
  body: string;
};

/** `MAX_POLICIES` in `apps/events/schemas.py`. Mirrored so the studio refuses
 *  what the server would, rather than surfacing a 400 after a save. */
export const MAX_POLICIES = 12;
export const POLICY_TITLE_MAX = 80;
export const POLICY_BODY_MAX = 600;

export const STEPS = [
  { id: 'basics', label: 'Basics', hint: 'Title and description' },
  { id: 'venue', label: 'Venue', hint: 'Where it happens' },
  { id: 'schedule', label: 'Schedule', hint: 'Dates and running order' },
  { id: 'tickets', label: 'Tickets', hint: 'Tiers, prices and capacity' },
  { id: 'media', label: 'Media', hint: 'Cover and gallery' },
  { id: 'details', label: 'Details', hint: 'Duration, age, access, FAQs' },
  { id: 'seo', label: 'Search', hint: 'How it appears in results' },
  { id: 'review', label: 'Review', hint: 'Check and publish' },
] as const;

export type StepId = (typeof STEPS)[number]['id'];

/** Steps whose content is edited directly on the server, so they need a saved
 *  draft before they do anything. The Studio says so rather than failing. */
export const SERVER_BACKED_STEPS: readonly StepId[] = ['media', 'details'];

/**
 * Is this draft still untouched — nothing typed, nothing on the server?
 *
 * The question the create screen asks before offering "copy a previous event".
 * It checks the fields somebody types FIRST rather than deep-equalling against
 * `emptyDraft()`, because `organizationId` is resolved by machine the moment
 * the account's organisations load, and a resolved organisation is not an
 * organizer having started work.
 *
 * `eventId` is the decisive one: once the draft exists on the server, copying
 * a different event would strand it, so the offer must be gone by then.
 */
export function isDraftUntouched(draft: Draft): boolean {
  if (draft.eventId) return false;
  return (
    !draft.title.trim() &&
    !draft.description.trim() &&
    !draft.venue.trim() &&
    !draft.city.trim() &&
    !draft.startsAt &&
    !draft.posterUrl &&
    draft.tiers.length === 0
  );
}

/**
 * A session, a running-order entry or a lineup, TYPED BEFORE THE EVENT EXISTS.
 *
 * ── WHY THESE ARE IN THE DRAFT AT ALL ────────────────────────────────────
 *
 * Sessions, the running order and the lineup are server-backed COLLECTIONS:
 * they POST to `/events/{id}/slots`, `/events/{id}/timeline` and
 * `/events/{id}/crew`, so each one needs an event id to address. Until the
 * draft has been saved there is no id, and those three sections used to say
 * so — a titled card containing nothing but "unlocks once the draft is saved"
 * and a list of the fields that would unlock it.
 *
 * That is accurate and it is a wall. An organizer filling a form top to
 * bottom meets three of them in a row on one step, and the answer to all
 * three is "go back two steps first".
 *
 * So the rows are STAGED HERE instead, exactly as `tiers` already are: typed
 * locally, held in the draft (and therefore in the local-first autosave, so
 * they survive a reload), and flushed by the save engine the moment an event
 * id exists. `use-wizard.ts` does the flushing; see `flushCollections` there.
 *
 * `tempId` is a client-side handle so a staged row can be removed again
 * before it has a server id. It is never sent.
 */
export type PendingSlot = {
  tempId: string;
  /** `datetime-local` text, converted with `toIso` at flush time. */
  startsAt: string;
  endsAt: string;
  label: string;
  eventDate?: string;
  templateId?: string;
};

export type PendingTimelineEntry = {
  tempId: string;
  kind: string;
  label: string;
  description: string;
  startsAt: string;
};

export type PendingFaq = {
  tempId: string;
  question: string;
  answer: string;
};

/**
 * A question staged before the event exists.
 *
 * The same arrangement `PendingFaq` has, for the same reason: a question is a
 * row keyed on an event, and the wizard is local-first, so there is a window
 * where somebody has written one and there is nothing to POST it to. It is
 * flushed by the save engine on the first create.
 *
 * `isRequired` is carried because it is the one field that changes what the
 * CHECKOUT does — `create_booking` refuses a booking missing a required
 * answer — so dropping it while staged would silently downgrade a question
 * between typing it and the draft saving.
 */
export type PendingQuestion = {
  tempId: string;
  prompt: string;
  kind: string;
  choices: string[];
  isRequired: boolean;
};

/** Client-side only; never sent. `crypto.randomUUID` where available, because
 *  a counter resets on reload and would collide with a restored draft. */
export function tempId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `t-${Math.random().toString(36).slice(2)}-${String(Date.now())}`;
}

export function emptyDraft(organizationId = ''): Draft {
  return {
    eventId: null,
    version: 1,
    organizationId,
    title: '',
    description: '',
    venue: '',
    city: '',
    address: '',
    state: '',
    inviteOnly: false,
    waitlistWhatsapp: false,
    accessCode: '',
    postalCode: '',
    category: '',
    customCategoryId: '',
    customCategoryLabel: '',
    pendingSlots: [],
    pendingTimeline: [],
    pendingFaqs: [],
    pendingQuestions: [],
    crewIds: [],
    placeId: '',
    latitude: null,
    longitude: null,
    startsAt: '',
    endsAt: '',
    schedule: emptyScheduleState(),
    posterUrl: '',
    shortDescription: '',
    durationMinutes: '',
    language: '',
    ageRestriction: '',
    accessibilityNotes: '',
    policies: [],
    highlightsIncluded: [],
    highlightsExcluded: [],
    guidelines: [],
    eventType: '',
    tags: [],
    seoTitle: '',
    seoDescription: '',
    tiers: [],
    pendingCoupons: [],
  };
}

/* ────────────────────── which organisation owns it ────────────────────── */

/**
 * The draft's autosave key, namespaced by account.
 *
 * It used to be one global `ee-event-draft-v1`, which is how a browser shared
 * between two accounts leaked a draft: whoever opened the Studio next restored
 * the other person's half-written event, `organizationId` and all, and every
 * save then posted an organisation they did not own — `POST /events` refusing
 * with "Only the owning organization can manage this event."
 *
 * Namespacing is the fix rather than clearing on sign-out, for two reasons.
 * Clearing only helps if sign-out actually happens (a shared machine is
 * usually a closed tab, not a sign-out), and it throws away the draft of
 * somebody who signs out and back in as THEMSELVES — which is the common case
 * and the one "never lose work" was written for. A per-account key survives
 * that and cannot leak across accounts even if nobody ever signs out.
 */
const STORAGE_PREFIX = 'ee-event-draft-v2';

/**
 * The old global key. Read by nobody now; deleted on first hydrate so a copy
 * of somebody's draft does not sit in shared storage forever.
 *
 * It is deliberately NOT migrated into the current account's namespace —
 * adopting it is precisely the leak this change removes, and there is no way
 * to tell whose it was. The loss is bounded: a draft complete enough to have
 * been created lives on the server and is in `/dashboard/events`; only
 * pre-creation local scraps go, once.
 */
const LEGACY_STORAGE_KEY = 'ee-event-draft-v1';

export function draftStorageKey(userId: string, eventId?: string | null): string {
  // ── AN EDIT GETS ITS OWN KEY ─────────────────────────────────────────────
  // Without the suffix, opening an existing event would restore the unsaved
  // NEW-event draft over it, and then saving would write somebody's half-typed
  // new event on top of a live one. Two different pieces of work, two keys.
  return eventId ? `${STORAGE_PREFIX}:${userId}:${eventId}` : `${STORAGE_PREFIX}:${userId}`;
}

export function discardLegacyDraft(): void {
  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Blocked or private storage. Nothing to clean up if it was never written.
  }
}

/**
 * Which organisation a draft may be created under.
 *
 * `GET /organizations/` returns exactly the ones this account owns, and
 * `EventService.create_event` refuses anything else — so an id that is not in
 * that list is not a preference to honour, it is a request the API will
 * reject. The rule:
 *
 * - a candidate the account owns is kept, always;
 * - otherwise, if the account owns exactly ONE organisation, that one is
 *   adopted — there is nothing to choose between, so a picker would be a
 *   question with a single answer;
 * - otherwise `''`, which `canCreate` treats as "not creatable yet" and
 *   `validate` reports as something to fix. With several organisations to
 *   choose from, picking the first is a GUESS, and the cost of guessing wrong
 *   is an event — and its payouts — attached to the wrong company.
 */
export function resolveOrganizationId(
  candidate: string,
  owned: readonly string[],
  /**
   * The organisation the last event was created under, if this browser
   * remembers one. It is not a guess in the sense the paragraph above warns
   * about — the organiser chose it last time, and nearly everybody who runs
   * several organisations runs one of them far more than the others — and it is
   * never hidden: the picker shows it chosen, one press from changing. Still
   * only honoured when the account owns it, for the same reason a stored draft's
   * organisation is.
   */
  lastUsed = '',
): string {
  if (candidate && owned.includes(candidate)) return candidate;
  if (owned.length === 1) return owned[0] ?? '';
  return lastUsed && owned.includes(lastUsed) ? lastUsed : '';
}

/** Where the last-used organisation is remembered. Per browser, never synced. */
export const LAST_ORGANIZATION_KEY = 'ee-last-organization';

/**
 * Rebuild a draft from whatever `localStorage` holds.
 *
 * Merged onto a fresh draft rather than used as-is. A draft written by an
 * older build has none of the fields added since, and
 * `draft.shortDescription.trim()` on an `undefined` is a white screen holding
 * someone's half-written event. The merge is also why the storage key does not
 * need bumping on every field: nothing is lost.
 *
 * `organizationId` is the one field the stored copy does NOT get to decide —
 * it is re-resolved against what the account owns on every restore, because
 * an organisation can be handed over, renamed or soft-deleted between
 * sessions, and a stale id here is the "Only the owning organization can
 * manage this event." error rather than a cosmetic mismatch.
 *
 * A draft that has ALREADY been created on the server under an organisation
 * this account does not own is discarded outright instead of repointed:
 * `organization_id` is set at `POST /events` and is not in the PATCH body, so
 * repointing would leave the wizard patching an event it cannot touch — a 403
 * on every autosave with no way out but clearing storage by hand. Dropping it
 * is recoverable; the event itself still exists for whoever does own it.
 */
export function restoreDraft(
  stored: Partial<Draft> | null | undefined,
  owned: readonly string[],
): Draft {
  const fresh = emptyDraft(resolveOrganizationId('', owned));
  if (!stored) return fresh;

  const organizationId = resolveOrganizationId(stored.organizationId ?? '', owned);
  if (stored.eventId && organizationId !== stored.organizationId) return fresh;

  return {
    ...fresh,
    ...stored,
    organizationId,
    // ── A RESTORED `blob:` COVER POINTS AT NOTHING ────────────────────────
    //
    // The whole draft is JSON-serialised into localStorage, and while a cover
    // is waiting to upload, `posterUrl` is a `blob:` URL for the local file.
    // A blob URL is scoped to the DOCUMENT that created it: reload the page
    // and it resolves to nothing, forever. The `File` behind it cannot be
    // serialised either, so there is no way to revive it.
    //
    // Restoring it anyway is what put a broken-image glyph in the wizard's
    // cover preview, its live Preview pane and the Search step's share card
    // -- three places whose job is showing what the event will look like, all
    // reporting damage instead of "no cover yet". Dropping it is the honest
    // state: the picture is genuinely gone, and the Media step then asks for
    // it again instead of pretending it is already there.
    posterUrl: stored.posterUrl?.startsWith('blob:') ? '' : (stored.posterUrl ?? ''),
    schedule: stored.schedule
      ? {
          ...emptyScheduleState(),
          ...stored.schedule,
          selectedDates: Array.isArray(stored.schedule.selectedDates)
            ? stored.schedule.selectedDates.filter((d): d is string => typeof d === 'string')
            : [],
        }
      : emptyScheduleState(),
    // Each tier is normalised for the same reason the draft itself is merged
    // onto a fresh one: a tier written before phases existed has no `phases`
    // array, and `tier.phases.map(...)` on an `undefined` is a white screen
    // holding somebody's half-written event.
    // Older stored drafts predate this field; `undefined.map` is a white screen.
    pendingCoupons: Array.isArray(stored.pendingCoupons) ? stored.pendingCoupons : [],
    tiers: Array.isArray(stored.tiers)
      ? stored.tiers.map((tier) => ({
          ...newTier(0),
          ...tier,
          presaleStart: typeof tier.presaleStart === 'string' ? tier.presaleStart : '',
          genderMale: typeof tier.genderMale === 'string' ? tier.genderMale : '',
          genderFemale: typeof tier.genderFemale === 'string' ? tier.genderFemale : '',
          phases: Array.isArray(tier.phases) ? tier.phases : [],
          groupBands: Array.isArray(tier.groupBands) ? tier.groupBands.map(normaliseBand) : [],
          groupOptions: Array.isArray(tier.groupOptions) ? tier.groupOptions : [],
          selectedDates: Array.isArray(tier.selectedDates) ? tier.selectedDates : [],
          selectedSlotIds: Array.isArray(tier.selectedSlotIds) ? tier.selectedSlotIds : [],
          buyerInfo: tier.buyerInfo
            ? { ...defaultBuyerInfoConfig(), ...tier.buyerInfo }
            : defaultBuyerInfoConfig(),
        }))
      : [],
    // Same reason as `tiers`, and it is NOT covered by the spread above: an
    // absent key is safe (`undefined` never survives `JSON.stringify`), but a
    // stored `null` round-trips intact and overwrites the fresh `[]`. A draft
    // written by a build that predates these fields is exactly that case, and
    // `draft.tags.length` on `null` is a white screen over real work.
    // A draft written before questions could be staged has no array here, and
    // `.map` on `undefined` is the white screen the band rows already caused
    // once. Normalised for the same reason `tiers` and `tags` are.
    // Drafts saved before these fields existed hold `undefined`, and `.trim()` on
    // it is a white screen over somebody's work.
    inviteOnly: stored.inviteOnly === true,
    waitlistWhatsapp: stored.waitlistWhatsapp === true,
    accessCode: typeof stored.accessCode === 'string' ? stored.accessCode : '',
    address: typeof stored.address === 'string' ? stored.address : '',
    state: typeof stored.state === 'string' ? stored.state : '',
    postalCode: typeof stored.postalCode === 'string' ? stored.postalCode : '',
    pendingQuestions: Array.isArray(stored.pendingQuestions) ? stored.pendingQuestions : [],
    pendingFaqs: Array.isArray(stored.pendingFaqs) ? stored.pendingFaqs : [],
    pendingSlots: Array.isArray(stored.pendingSlots) ? stored.pendingSlots : [],
    pendingTimeline: Array.isArray(stored.pendingTimeline) ? stored.pendingTimeline : [],
    highlightsIncluded: asStrings(stored.highlightsIncluded),
    highlightsExcluded: asStrings(stored.highlightsExcluded),
    guidelines: asStrings(stored.guidelines),
    tags: asStrings(stored.tags),
  };
}

/**
 * One stored group band, brought up to the current shape.
 *
 * ── IT MIGRATES, IT DOES NOT BLANK ───────────────────────────────────────
 *
 * The previous shape held a PER-TICKET `price`; this one holds the group
 * TOTAL. Defaulting `totalPrice` to `''` would have been safe and would have
 * silently emptied a price the organizer had already typed, which is the
 * quieter half of the same bug. The total is the per-ticket figure multiplied
 * by the group size — the exact inverse of what `bandUnitPriceMinor` does on
 * the way out, so a draft saved before this change reopens showing the same
 * money.
 *
 * Everything is read defensively because the source is `localStorage`: it can
 * hold anything a previous build, a hand edit or a half-finished write left
 * there, and this runs while drawing the page.
 */
function normaliseBand(band: Partial<DraftGroupBand> & { price?: unknown }): DraftGroupBand {
  const minQuantity = typeof band.minQuantity === 'string' ? band.minQuantity : '';

  let totalPrice = typeof band.totalPrice === 'string' ? band.totalPrice : '';
  if (!totalPrice && typeof band.price === 'string' && band.price !== '') {
    const people = Number(minQuantity);
    const perTicket = Number(band.price);
    totalPrice =
      Number.isFinite(people) && people >= 2 && Number.isFinite(perTicket)
        ? String(perTicket * people)
        : band.price;
  }

  return {
    key: typeof band.key === 'string' && band.key ? band.key : `band-${minQuantity || 'x'}`,
    minQuantity,
    totalPrice,
    description: typeof band.description === 'string' ? band.description : '',
  };
}

/** A stored value we can safely treat as a list of strings. */
export function asStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

export function newTier(index: number): DraftTier {
  return {
    key: `tier-${index}-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    ticketKind: 'general',
    description: '',
    extendedDescription: '',
    perks: [],
    price: '',
    quantity: '',
    minPerOrder: '1',
    maxPerOrder: '10',
    saleAvailability: 'immediate',
    saleStart: '',
    saleEnd: '',
    presaleStart: '',
    genderMale: '',
    genderFemale: '',
    accessScope: 'all_dates',
    selectedDates: [],
    selectedSlotIds: [],
    groupOptions: [],
    buyerInfo: defaultBuyerInfoConfig(),
    phases: [],
    groupBands: [],
  };
}

export function newGroupBand(index: number): DraftGroupBand {
  return {
    key: `band-${index}-${Math.random().toString(36).slice(2, 8)}`,
    minQuantity: '',
    totalPrice: '',
    description: '',
  };
}

export function newPhase(index: number): DraftPhase {
  return {
    key: `phase-${index}-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    price: '',
    endsAt: '',
    quantity: '',
  };
}

/* ─────────────────────────── validation ─────────────────────────── */

export type Issue = {
  step: StepId;
  field: string;
  message: string;
  /**
   * `'required'` marks "this field is empty" — true of EVERY field on a form
   * nobody has touched yet. The form holds these back until the organiser has
   * tried to save or the draft exists, so a blank form is not drawn as a page of
   * red errors. Wrong values (too long, in the past) are not of this kind and
   * show as soon as they exist.
   */
  kind?: 'required';
};

export const TITLE_MAX = 200;
export const VENUE_MAX = 255;
export const CITY_MAX = 120;
/**
 * ── THIS ONE IS A GUIDELINE, AND EVERY OTHER CAP IN THIS BLOCK IS A RULE ──
 *
 * `description` is `serializers.CharField(required=False, allow_blank=True)` on
 * BOTH `CreateEventRequestSerializer` and `UpdateEventRequestSerializer`
 * (`apps/events/schemas.py`) — no `max_length` on either, over a `TextField`
 * column with no cap. So the server accepts a description of any length, and
 * 1200 is an EDITORIAL number: the length at which an event description stops
 * being read.
 *
 * That distinction decides the behaviour, and getting it wrong is expensive in
 * exactly one direction. This value moved from 2000 to 1200, so there are
 * already-saved drafts sitting between the two. If the counter were treated as
 * a limit, every one of those would become unsavable — or, worse, silently
 * truncated — because a number in this file changed. An organiser would lose
 * eight hundred characters they wrote and the API would have accepted, and
 * nothing anywhere would say why.
 *
 * So the rules for this constant, which the UI must honour:
 *
 *   - `TextArea` never sets `maxLength` from it. Typing past 1200 is allowed.
 *   - Nothing here truncates. `toCreateInput` / `toPatchInput` send the
 *     description verbatim (they do not even `.trim()` it — see `toPatchInput`).
 *   - `validate()` deliberately does NOT include `description` in the `capped`
 *     list below, so an over-length description raises no `Issue`: it cannot
 *     block a save, cannot turn the Basics step red, and cannot hold
 *     `completion()` under 100%.
 *   - The counter WARNS instead (amber, `over` state) and says what the number
 *     is for.
 *
 * Contrast `SHORT_DESCRIPTION_MAX` and the SEO caps immediately below: those
 * ARE the columns' own `max_length`, so they are hard, they set `maxLength` on
 * the input, and `validate()` raises on them.
 */
export const DESCRIPTION_SOFT_MAX = 1200;

/**
 * THE DESCRIPTION IS TRIMMED TO THE LIMIT, NOT JUST WARNED ABOUT.
 *
 * The note above records why it used to be advisory: drafts saved between the
 * old 2000 and 1200 would have been silently cut. Organisers asked for the
 * opposite — type or paste past the limit and have it trimmed for them rather
 * than chased by a warning. So the field trims as you type or paste, and the
 * create/patch payloads trim again, which also covers an older, longer draft
 * the moment it is next saved.
 */
export const clampDescription = (value: string): string => value.slice(0, DESCRIPTION_SOFT_MAX);

/* Content-field caps. Every one is the column's own `max_length`, so the
 * counter turns red at exactly the point the API would refuse. */
export const SHORT_DESCRIPTION_MAX = 200;
export const LANGUAGE_MAX = 80;
export const AGE_RESTRICTION_MAX = 60;
export const ACCESSIBILITY_MAX = 500;
/** 70 and 160 are Google's own truncation points, and they are what the
 *  columns were sized to — the counter and the search preview agree. */
export const SEO_TITLE_MAX = 70;
export const SEO_DESCRIPTION_MAX = 160;
/**
 * The one-line summary reads best at 15–30 WORDS, and that is a different
 * measurement from `SHORT_DESCRIPTION_MAX`.
 *
 * `short_description` is `max_length=200` — a column, and therefore a rule: at
 * 201 characters the API refuses, `validate()` raises, and the input's own
 * `maxLength` stops the keystroke. The word band is advice about the same
 * field: 200 characters is roughly 30 words of ordinary English, so the two
 * bite at about the same place, but they answer different questions. "Is this
 * sentence the right LENGTH to read" is a word question; nobody composes to a
 * character budget.
 *
 * It is advice and stays advice. Nothing here raises an `Issue`, sets an
 * `aria-invalid`, or blocks a save: an organiser with a fourteen-word summary
 * that reads perfectly is not wrong, and a form that refuses it would be
 * asking them to pad a sentence to satisfy a counter.
 */
export const SHORT_DESCRIPTION_WORDS_MIN = 15;
export const SHORT_DESCRIPTION_WORDS_MAX = 30;

/**
 * How many words a value holds.
 *
 * Split on any run of whitespace — not on `' '` — because a summary pasted out
 * of a document arrives carrying newlines and non-breaking spaces, and
 * `'a\nb'.split(' ')` is one "word". The leading/trailing trim is what stops a
 * field containing only spaces counting as one.
 */
export function countWords(value: string): number {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/**
 * Where a value sits against a word band, as a state a counter can colour.
 *
 * `empty` is its own answer rather than folding into `short`: a field nobody
 * has typed in yet is not too brief, it is untouched, and colouring it as a
 * problem is how a form greets somebody with a page of warnings.
 */
export type WordRange = 'empty' | 'short' | 'ok' | 'long';

export function wordRange(
  value: string,
  min = SHORT_DESCRIPTION_WORDS_MIN,
  max = SHORT_DESCRIPTION_WORDS_MAX,
): WordRange {
  const words = countWords(value);
  if (words === 0) return 'empty';
  if (words < min) return 'short';
  if (words > max) return 'long';
  return 'ok';
}

/** 30 days. `PositiveIntegerField`, so 0 is storable but meaningless. */
export const DURATION_MAX_MINUTES = 60 * 24 * 30;

/** `TicketingService.MAX_PHASES`. A schedule is a handful of named steps, not
 *  a curve, and the service raises `InvalidPhaseScheduleError` past this. */
export const MAX_PHASES = 5;
/** `SalePhase.name`'s own `max_length`. */
export const PHASE_NAME_MAX = 40;

/**
 * Every rule `_validate_phase_schedule` enforces, as sentences.
 *
 * It is a separate exported function rather than inline in `validate()` because
 * the save engine needs the same answer: a tier whose schedule the server would
 * refuse must not be SENT (see `tierIsSavable`), or every autosave from that
 * keystroke on is a 400 the organizer cannot act on.
 *
 * Prices are compared in MINOR units, the same conversion `toTierInput` does —
 * comparing the rupee strings would make "500" and "500.00" different numbers
 * and 0.1 + 0.2 decide whether a schedule is legal.
 */
/** Mirrors `TicketingService.MAX_GROUP_BANDS`. */
export const MAX_GROUP_BANDS = 5;

/**
 * What is wrong with a tier's group prices, in the organiser's words.
 *
 * MIRRORS `_validate_group_bands` on the server, which is the authority — this
 * exists so the mistake is named beside the field rather than arriving as a
 * 400 the autosave cannot act on. Every rule here has a counterpart there; the
 * server is what actually refuses.
 *
 * The `max_per_order` rule is checked against the tier's OWN field, which is
 * the same merged-row reasoning the server applies: both numbers move on the
 * same form, and a band beyond the per-order cap is a control that can never
 * fire.
 */
export function groupBandIssues(tier: DraftTier): string[] {
  const problems: string[] = [];
  const where = tier.name.trim() || 'This ticket';
  if (tier.groupBands.length > MAX_GROUP_BANDS) {
    problems.push(`${where}: at most ${MAX_GROUP_BANDS} group prices.`);
  }

  const facePrice = toMinor(tier.price);
  const cap = Number(tier.maxPerOrder);
  let previousMin: number | null = null;
  let previousPrice: number | null = null;

  tier.groupBands.forEach((band, index) => {
    // The organizer's own name for the band leads the message when they gave
    // one — "Family" is what they will look for on the form, where
    // "4+ tickets" makes them count rows.
    const label =
      (band.description ?? '').trim() ||
      (band.minQuantity ? `${band.minQuantity} people` : `Group price ${index + 1}`);
    const minimum = Number(band.minQuantity);
    // Compared as the PER-UNIT figure the server will store and charge, not
    // as the total that was typed: the ordering rules ("never dearer than a
    // smaller group", "never above face price") are per-ticket rules, and a
    // larger group legitimately has a larger TOTAL.
    const price = bandUnitPriceMinor(band);

    if (band.minQuantity === '' || !Number.isInteger(minimum) || minimum < 2) {
      problems.push(`${where}: "${label}" starts at 2 tickets or more — one is the normal price.`);
    } else {
      if (previousMin !== null && minimum <= previousMin) {
        problems.push(`${where}: "${label}" has to start at a bigger group than the one above.`);
      }
      if (Number.isFinite(cap) && tier.maxPerOrder !== '' && minimum > cap) {
        problems.push(
          `${where}: "${label}" can never apply — this ticket allows at most ${cap} per order.`,
        );
      }
      previousMin = minimum;
    }

    if (band.totalPrice === '' || !Number.isFinite(price) || price < 1) {
      // Above ₹0, matching the phase rule: a free group is a different
      // product, not a discount.
      problems.push(`${where}: "${label}" needs a total above ₹0.`);
      return;
    }
    if (Number.isFinite(facePrice) && tier.price !== '' && price > facePrice) {
      // The server IGNORES a band above face price rather than billing it, so
      // this can never overcharge — but a control that silently does nothing
      // is worse than one that is refused.
      problems.push(`${where}: "${label}" costs more than the normal price.`);
    }
    if (previousPrice !== null && price > previousPrice) {
      problems.push(`${where}: "${label}" costs more per ticket than a smaller group.`);
    }
    previousPrice = price;
  });

  return problems;
}

export function phaseIssues(tier: DraftTier): string[] {
  const problems: string[] = [];
  const where = tier.name.trim() || 'This ticket';
  if (tier.phases.length > MAX_PHASES) {
    problems.push(`${where}: at most ${MAX_PHASES} pricing phases.`);
  }

  const facePrice = toMinor(tier.price);
  let previous: number | null = null;
  tier.phases.forEach((phase, index) => {
    const label = phase.name.trim() || `Phase ${index + 1}`;
    if (!phase.name.trim()) {
      // `label` already falls back to `Phase N`, so this uses it like every
      // other message here. It previously said `phase 2 needs a name.` beside
      // `"Phase 2" needs a price above ₹0.` -- two conventions in one list,
      // which reads as two different things being wrong.
      problems.push(`${where}: "${label}" needs a name.`);
    } else if (phase.name.length > PHASE_NAME_MAX) {
      problems.push(`${where}: "${label}" is capped at ${PHASE_NAME_MAX} characters.`);
    }

    const price = toMinor(phase.price);
    if (phase.price === '' || !Number.isFinite(price) || price < 1) {
      // > 0, matching the serializer: a free phase is a different product, not
      // a discount, and the tier's own price is where "free" is expressed.
      problems.push(`${where}: "${label}" needs a price above ₹0.`);
    } else {
      if (Number.isFinite(facePrice) && tier.price !== '' && price > facePrice) {
        // The server IGNORES a phase priced above face price rather than
        // billing it, so this can never overcharge anybody — but a phase that
        // silently does nothing is worse than one that is refused.
        problems.push(`${where}: "${label}" costs more than the ticket's own price.`);
      }
      if (previous !== null && price < previous) {
        problems.push(`${where}: "${label}" is cheaper than the phase before it.`);
      }
      previous = price;
    }

    if (!phase.endsAt && !phase.quantity) {
      problems.push(`${where}: "${label}" needs an end time or a seat cap.`);
    }
    if (phase.quantity) {
      const cap = Number(phase.quantity);
      if (!Number.isInteger(cap) || cap < 1) {
        problems.push(`${where}: "${label}" needs a whole seat cap of at least 1.`);
      }
    }
  });
  return problems;
}

/**
 * Whether this tier may be SENT to the API yet.
 *
 * The save engine's gate, and it has to include the schedule. A phase is typed
 * one field at a time, so for as long as it takes to fill in four inputs the
 * tier carries a schedule the serializer refuses — a phase with a blank name, or
 * no price, or neither bound. Sending it means every autosave from that
 * keystroke until the last one is a 400, on the screen whose entire promise is
 * that work is never lost, with nothing the organizer can act on: the tier's own
 * fields are all valid.
 *
 * So an incomplete schedule makes the tier unsavable rather than unsendable-and-
 * failing, exactly as an unnamed tier already does. `phaseIssues` is the single
 * statement of the rules; this is the one place that turns them into a verdict.
 */
export function tierIsSavable(tier: DraftTier): boolean {
  const isGroup = tier.ticketKind === 'group_pass';
  const minOrd = Number(tier.minPerOrder || '1');
  const maxOrd = Number(tier.maxPerOrder || '10');
  const selDates = tier.selectedDates ?? [];
  const selSlots = tier.selectedSlotIds ?? [];
  const opts = tier.groupOptions ?? [];
  if (!tier.name.trim()) return false;
  if (!Number.isInteger(minOrd) || minOrd < 1 || !Number.isInteger(maxOrd) || minOrd > maxOrd) {
    return false;
  }
  if (tier.accessScope === 'selected_dates' && selDates.length === 0) return false;
  if (tier.accessScope === 'selected_sessions' && selSlots.length === 0) return false;
  if (tier.saleStart && tier.saleEnd && new Date(tier.saleEnd) <= new Date(tier.saleStart)) {
    return false;
  }
  if (isGroup) {
    return groupOptionIssues(tier.name, opts).length === 0;
  }
  const priceNum = Number(tier.price);
  if (tier.ticketKind === 'free_entry' && priceNum !== 0) return false;
  return Boolean(
    tier.price !== '' &&
      Number.isFinite(priceNum) &&
      priceNum >= 0 &&
      Number.isInteger(Number(tier.quantity)) &&
      Number(tier.quantity) >= 1 &&
      phaseIssues(tier).length === 0 &&
      groupBandIssues(tier).length === 0,
  );
}

/** Rupees typed in a field -> integer paise. Exported nowhere: the two callers
 *  that need it are in this module, and one of them is the API boundary. */
function toMinor(rupees: string): number {
  return Math.round(Number(rupees) * 100);
}

/**
 * Every rule here mirrors one the backend enforces, so the wizard never lets
 * through something the API will reject — and never blocks something it would
 * have accepted. `starts_at must be in the future` and `ends_at must be after
 * starts_at` are `CreateEventRequestSerializer`'s own validators; the tier
 * rules are `CreateTicketTypeRequestSerializer`'s.
 */
export function validate(
  draft: Draft,
  now = new Date(),
  serverSlots?: readonly EventSlot[],
): Issue[] {
  const issues: Issue[] = [];

  // Reachable only when the account owns MORE THAN ONE organisation and has
  // not said which — a single organisation is adopted automatically, and one
  // that is not owned is never carried this far. Without this the wizard just
  // stopped saving: `canCreate` was false, the badge said "Saved on this
  // device", and nothing on screen said why.
  if (!draft.organizationId) {
    issues.push({
      step: 'basics',
      field: 'organizationId',
      message: 'Choose which organisation is running this event.',
      kind: 'required',
    });
  }

  if (!draft.title.trim()) {
    issues.push({
      step: 'basics',
      field: 'title',
      message: 'A title is required.',
      kind: 'required',
    });
  } else if (draft.title.length > TITLE_MAX) {
    issues.push({
      step: 'basics',
      field: 'title',
      message: `Titles are capped at ${TITLE_MAX} characters.`,
    });
  }

  if (!draft.venue.trim()) {
    issues.push({
      step: 'venue',
      field: 'venue',
      message: 'A venue is required.',
      kind: 'required',
    });
  } else if (draft.venue.length > VENUE_MAX) {
    issues.push({ step: 'venue', field: 'venue', message: `Capped at ${VENUE_MAX} characters.` });
  }
  if (!draft.city.trim()) {
    issues.push({
      step: 'venue',
      field: 'city',
      message: 'A city is required.',
      kind: 'required',
    });
  } else if (draft.city.length > CITY_MAX) {
    issues.push({ step: 'venue', field: 'city', message: `Capped at ${CITY_MAX} characters.` });
  }

  if (!draft.startsAt) {
    issues.push({
      step: 'schedule',
      field: 'startsAt',
      message: 'A start time is required.',
      kind: 'required',
    });
  } else {
    const starts = new Date(draft.startsAt);
    if (Number.isNaN(starts.valueOf())) {
      issues.push({ step: 'schedule', field: 'startsAt', message: 'That is not a valid date.' });
    } else if (starts <= now && !draft.eventId) {
      // The backend rejects a NEW event in the past outright, so catching it
      // here saves a round trip that would otherwise land as a red banner after
      // autosave. A SAVED event is never judged on its start time: changing a
      // price on one that began earlier must not be blocked by a date nobody
      // touched (the server only judges a start that actually moves).
      issues.push({
        step: 'schedule',
        field: 'startsAt',
        message: 'The start time has to be in the future.',
      });
    }
  }
  if (draft.endsAt && draft.startsAt) {
    if (new Date(draft.endsAt) <= new Date(draft.startsAt)) {
      issues.push({
        step: 'schedule',
        field: 'endsAt',
        message: 'The end time has to be after the start.',
      });
    }
  }

  // Schedule date & session matrix validation: active whenever dates or sessions
  // are configured (or when live server slots are passed in), preserving legacy
  // fixtures that supply `startsAt` alone.
  const canValidateSessions = !draft.eventId || serverSlots !== undefined;
  if (
    canValidateSessions &&
    (draft.schedule.selectedDates.length > 0 ||
      draft.pendingSlots.length > 0 ||
      (serverSlots && serverSlots.length > 0))
  ) {
    const normalized = normalizeScheduleSessions(draft.pendingSlots, serverSlots ?? []);
    const scheduleIssues = validateScheduleStep(draft.schedule, normalized);
    for (const issue of scheduleIssues) {
      issues.push({
        step: 'schedule',
        field: issue.field,
        message: issue.message,
      });
    }
  }

  // Content fields. Only length and range are checked — every one is
  // optional, so "empty" is never an issue. The caps mirror the columns, so
  // the counter turning red and the API refusing happen at the same character.
  //
  // `description` is ABSENT from this list on purpose and must stay absent:
  // `DESCRIPTION_SOFT_MAX` is editorial, not a column, so raising an `Issue`
  // on it would block the save of a description the API accepts — and would do
  // it retroactively to every draft written while the number was 2000. See the
  // constant's own note.
  const capped: Array<[StepId, string, string, number]> = [
    ['details', 'shortDescription', draft.shortDescription, SHORT_DESCRIPTION_MAX],
    ['details', 'language', draft.language, LANGUAGE_MAX],
    ['details', 'ageRestriction', draft.ageRestriction, AGE_RESTRICTION_MAX],
    ['details', 'accessibilityNotes', draft.accessibilityNotes, ACCESSIBILITY_MAX],
    ['seo', 'seoTitle', draft.seoTitle, SEO_TITLE_MAX],
    ['seo', 'seoDescription', draft.seoDescription, SEO_DESCRIPTION_MAX],
  ];
  for (const [step, field, value, max] of capped) {
    if (value.length > max) {
      issues.push({ step, field, message: `Capped at ${max} characters.` });
    }
  }

  if (draft.durationMinutes !== '') {
    const minutes = Number(draft.durationMinutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > DURATION_MAX_MINUTES) {
      issues.push({
        step: 'details',
        field: 'durationMinutes',
        message: 'Give a whole number of minutes, or leave it blank.',
      });
    }
  }

  draft.tiers.forEach((tier, index) => {
    const where = tier.name.trim() || `Ticket ${index + 1}`;
    const isGroup = tier.ticketKind === 'group_pass';
    if (!tier.name.trim()) {
      issues.push({ step: 'tickets', field: tier.key, message: `${where} needs a name.` });
    }

    if (isGroup) {
      for (const message of groupOptionIssues(tier.name, tier.groupOptions ?? [])) {
        issues.push({ step: 'tickets', field: tier.key, message });
      }
    } else {
      const price = Number(tier.price);
      if (tier.price === '' || Number.isNaN(price) || price < 0) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where} needs a price (0 for free).`,
        });
      } else if (tier.ticketKind === 'free_entry' && price !== 0) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where}: Free Entry tickets must have a price of ₹0.`,
        });
      }
      const quantity = Number(tier.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where} needs a quantity of at least 1.`,
        });
      }
    }

    const bookingCap = tierBookingCapacity(tier);
    const minOrder = Number(tier.minPerOrder || '1');
    const maxOrder = Number(tier.maxPerOrder || '10');
    if (!Number.isInteger(minOrder) || minOrder < 1) {
      issues.push({
        step: 'tickets',
        field: tier.key,
        message: `${where}: minimum per order must be at least 1.`,
      });
    } else if (!Number.isInteger(maxOrder) || maxOrder < minOrder) {
      issues.push({
        step: 'tickets',
        field: tier.key,
        message: `${where}: minimum per order cannot exceed maximum per order.`,
      });
    } else if (bookingCap >= 1 && maxOrder > bookingCap) {
      issues.push({
        step: 'tickets',
        field: tier.key,
        message: `${where}: maximum per order (${maxOrder}) cannot exceed available quantity (${bookingCap}).`,
      });
    }

    const availableScheduleDates = scheduleDatesWithFallback(
      draft.schedule.selectedDates,
      serverSlots ?? [],
      draft.startsAt,
    );
    const tierDates = tier.selectedDates ?? [];
    const tierSlots = tier.selectedSlotIds ?? [];
    if (tier.accessScope === 'selected_dates') {
      if (tierDates.length === 0) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where}: select at least one event date.`,
        });
      } else if (
        availableScheduleDates.length > 0 &&
        tierDates.some((d) => !availableScheduleDates.includes(d))
      ) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where}: one or more selected dates are no longer in the schedule.`,
        });
      }
    } else if (tier.accessScope === 'selected_sessions') {
      if (tierSlots.length === 0) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where}: select at least one session.`,
        });
      } else if (serverSlots && serverSlots.length > 0) {
        const validSlotIds = new Set(serverSlots.map((s) => s.id));
        if (tierSlots.some((id) => !validSlotIds.has(id))) {
          issues.push({
            step: 'tickets',
            field: tier.key,
            message: `${where}: one or more selected sessions are no longer in the schedule.`,
          });
        }
      }
    }

    if (tier.presaleStart) {
      if (!tier.saleStart) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where}: set when general sales open before adding a pre-sale.`,
        });
      } else if (new Date(tier.presaleStart) >= new Date(tier.saleStart)) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where}: the pre-sale must start before general sales open.`,
        });
      }
    }
    for (const [label, value] of [
      ['male', tier.genderMale],
      ['female', tier.genderFemale],
    ] as const) {
      if (value.trim() !== '' && !(Number(value) >= 0)) {
        issues.push({
          step: 'tickets',
          field: tier.key,
          message: `${where}: the ${label} price must be a number.`,
        });
      }
    }
    if (tier.saleStart && tier.saleEnd && new Date(tier.saleEnd) <= new Date(tier.saleStart)) {
      issues.push({
        step: 'tickets',
        field: tier.key,
        message: `${where}: sales must end after they start.`,
      });
    }
    // Keyed on the tier, so the schedule's problems appear inside the card that
    // holds it rather than in a list somewhere else on the step.
    for (const message of phaseIssues(tier)) {
      issues.push({ step: 'tickets', field: tier.key, message });
    }
    for (const message of groupBandIssues(tier)) {
      issues.push({ step: 'tickets', field: tier.key, message });
    }
  });

  return issues;
}

/**
 * The publish gate, mirrored client-side.
 *
 * `apps/events/publish_checks.py` runs a registered list before draft→live,
 * and `ticketing` registers "has at least one ticket type". Showing that here
 * lets the Review step say WHY publish is disabled instead of offering a
 * button that fails. The server still enforces it — this is a mirror, not a
 * replacement, and if a check is added server-side the API will still refuse.
 */
/**
 * The unsaved-draft blocker, exported by name so the Review step can recognise
 * it and append the live CAUSE (the save error, the missing field, or
 * "offline") underneath. The string itself stays static here — this module is
 * pure and has no access to the save engine's state.
 */
export const UNSAVED_DRAFT_BLOCKER = 'The draft has not been saved yet.';

/**
 * The poster blocker, exported by name so the MEDIA step can draw the same
 * sentence beside the empty picker rather than writing a second one. Two
 * copies of a requirement is how the checklist and the form end up telling an
 * organizer different things.
 */
export const POSTER_BLOCKER = 'An event poster is required.';

export function publishBlockers(
  draft: Draft,
  /** The caller's organisations, with the level the server gates on. Optional
   *  so existing callers keep working; when absent the verification clause is
   *  simply not mirrored, which is the old (weaker) behaviour rather than a
   *  wrong one. */
  organizations?: readonly { id: string; name: string; verified_level: string }[],
): string[] {
  const blockers: string[] = [];
  if (!draft.eventId) blockers.push(UNSAVED_DRAFT_BLOCKER);

  // THE GATE THE SERVER APPLIES FIRST, AND THE ONE THIS USED TO MISS.
  //
  // `publish_event` refuses an unverified organisation before it runs a single
  // readiness check. Mirroring only the readiness checks meant somebody could
  // complete eight steps, watch every item on the review checklist turn green,
  // press Submit, and be told their organisation is not verified — a fact that
  // was knowable before they typed the title. It is stated here, at the top,
  // because it is not something they can fix on this screen.
  const organization = organizations?.find((entry) => entry.id === draft.organizationId);
  if (organization && organization.verified_level !== 'verified') {
    blockers.push(
      organization.verified_level === 'pending'
        ? `${organization.name} is still being verified. You can keep editing; submit once it is approved.`
        : `${organization.name} needs to be verified before it can put an event on sale.`,
    );
  }

  if (draft.tiers.length === 0) blockers.push('Add at least one ticket type.');
  if (draft.tiers.some((tier) => !tier.serverId)) {
    blockers.push('One or more ticket types have not saved yet.');
  }

  // The server's `_require_tags`.
  //
  // HERE AND NOT IN `validate()`, deliberately. `stepStatus` turns any Issue
  // into a red step, and `completion()` counts `validate(draft).length === 0`
  // — so a minimum in there would paint a step red and pin the progress bar
  // below 100% on a brand-new draft, before the picker had even been
  // scrolled to. A blocker is the honest shape: it appears on the review
  // checklist, names the number, and jumps to the step that fixes it.
  if (draft.tags.length < MIN_TAGS_TO_PUBLISH) {
    const missing = MIN_TAGS_TO_PUBLISH - draft.tags.length;
    blockers.push(
      `Pick ${missing} more tag${missing === 1 ? '' : 's'} so people browsing can find this event.`,
    );
  }

  // The server's `_require_poster`.
  //
  // A blocker rather than an Issue, for the same reason the tag minimum is
  // one: `stepStatus` turns an Issue into a RED step and `completion` counts
  // `validate(draft).length === 0`, so putting it there would paint Media red
  // on a draft whose title has only just been typed. The poster is required
  // to PUBLISH, not to save.
  //
  // The blue placeholder the cards and the hero fall back to is a
  // BROKEN-IMAGE fallback, never a bypass: without artwork the event page's
  // LCP element, the front-page card, the OG image and the issued ticket are
  // all a flat rectangle.
  if (!draft.posterUrl) blockers.push(POSTER_BLOCKER);

  // The server's `_require_future_start`: only an event that is already OVER
  // is refused — its end time, or a day after the start when it has none.
  // Mirrors NO_END_GRACE in apps/events/publish_checks.py.
  if (eventIsOver(draft.startsAt, draft.endsAt)) {
    blockers.push('This event has already finished. Change its date to a future one to submit it.');
  }
  return blockers;
}

/** Which steps are complete, for the rail's check marks. */
export function stepStatus(
  draft: Draft,
  issues: Issue[],
): Record<StepId, 'done' | 'todo' | 'error'> {
  const has = (step: StepId) => issues.some((issue) => issue.step === step);
  const touched: Record<StepId, boolean> = {
    basics: Boolean(draft.title.trim()),
    venue: Boolean(draft.venue.trim() || draft.city.trim()),
    schedule: Boolean(draft.startsAt),
    tickets: draft.tiers.some((tier) => tierIsSavable(tier)),
    // Media is REQUIRED now (`publish_checks._require_poster`), so "done"
    // meaning "has a poster" is the literal truth rather than a nag. This
    // comment used to say the opposite and the code was already right.
    media: Boolean(draft.posterUrl),
    // "Done" means the organizer said something, not that they filled in every
    // field: an event with no age restriction is a complete event.
    details: Boolean(
      draft.shortDescription.trim() ||
        draft.durationMinutes ||
        draft.language.trim() ||
        draft.ageRestriction.trim() ||
        draft.accessibilityNotes.trim(),
    ),
    seo: Boolean(draft.seoTitle.trim() || draft.seoDescription.trim()),
    review: false,
  };
  const out = {} as Record<StepId, 'done' | 'todo' | 'error'>;
  for (const step of STEPS) {
    out[step.id] = has(step.id) ? 'error' : touched[step.id] ? 'done' : 'todo';
  }
  out.review = publishBlockers(draft).length === 0 && issues.length === 0 ? 'done' : 'todo';
  return out;
}

/** 0–100, weighted by the steps that actually gate a publish. */
/**
 * How close this draft is to being SUBMITTABLE — which is the only thing a
 * progress bar on this form can honestly mean.
 *
 * ── IT USED TO DISAGREE WITH THE SUBMIT BUTTON, IN BOTH DIRECTIONS ────────
 *
 * The old list was six hand-written field checks that had drifted from the
 * rules the form actually enforces:
 *
 *   - It counted `posterUrl`, which is RECOMMENDED and not required. A
 *     perfectly publishable event with no cover sat at 83% forever, so the bar
 *     under-reported work that was finished.
 *   - It ignored `validate()` completely. A tier with an unnamed pricing phase,
 *     a phase priced at ₹0, a start time in the past — none of it registered,
 *     so the bar read 100% while "Submit for approval" was disabled with four
 *     things to fix beneath it. A progress meter that says done next to a
 *     control that says no is worse than no meter: it makes somebody hunt for a
 *     fault in the button.
 *
 * So the last check is now "nothing is refused" rather than "has a picture",
 * and 100% means exactly what the reader assumes: press Submit and it goes.
 * The four field checks stay separate from it so the bar still MOVES while an
 * empty form is filled in — collapsing everything into `validate` would leave
 * it at 0% until the very last keystroke, which is not progress, it is a light.
 */
export function completion(draft: Draft): number {
  const checks = [
    Boolean(draft.title.trim()),
    Boolean(draft.venue.trim()),
    Boolean(draft.city.trim()),
    Boolean(draft.startsAt) && !eventIsOver(draft.startsAt, draft.endsAt),
    draft.tiers.length > 0,
    // Counted again, and the note below explaining why it was REMOVED is the
    // history rather than the rule: `poster_url` was recommended when that was
    // written and is a publish gate now, so a draft without one genuinely is
    // not finished. A bar that read 100% beside a Publish button refusing for
    // a missing poster would be the exact disagreement the rest of this
    // function exists to end.
    Boolean(draft.posterUrl),
    // The gate itself, and everything it does not cover.
    //
    // `validate` catches bad VALUES. It knows nothing about SAVE state, so a
    // draft whose tiers had not reached the server yet still read 100% beside
    // a disabled Submit and "One or more ticket types have not saved yet" —
    // the same disagreement, one layer down.
    //
    // The organisation-verification blocker is deliberately NOT counted. It is
    // real and it does block submission, but it is not the organizer's work to
    // finish: an operator has to approve them. Holding the bar at 83% for a
    // form they have completed would be a different lie. Review states that
    // one on its own, at the top, where it cannot be mistaken for a field.
    validate(draft).length === 0 &&
      Boolean(draft.eventId) &&
      draft.tiers.every((tier) => tier.serverId),
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

/* ─────────────────────────── API mapping ─────────────────────────── */

/** `datetime-local` has no zone; the browser's own offset is the honest
 *  interpretation of what the organizer typed. */
/**
 * A NEW draft, filled from an event that already exists.
 *
 * ── WHY THIS REPLACED A SERVER-SIDE COPY ─────────────────────────────────
 *
 * `POST /events/{id}/duplicate` used to create a row titled "Copy of ..." the
 * instant somebody pressed a button, and both halves of that were wrong: a
 * press should not write, and a copy of a monthly residency IS that residency
 * rather than something called "Copy of" it. The events list in the report
 * that killed it held five stacked "Copy of Copy of ..." drafts nobody meant
 * to keep.
 *
 * The argument FOR the server copy was real at the time and is worth stating,
 * because it is why this could not have been written earlier: the collections
 * that make a copy worth having — tiers, sessions, running order, lineup,
 * FAQs — live in their own tables, and a client prefill could only carry the
 * scalar columns the draft model held. That stopped being true when those
 * collections became STAGED draft state (`PendingSlot` and friends), flushed
 * on first save. All of them come across now, and nothing is written until
 * the organizer decides to save.
 *
 * ── WHAT IS STRIPPED, AND WHY EACH ONE ───────────────────────────────────
 *
 * `eventId` and `version`, so the save engine takes the CREATE path. Leaving
 * them would make the first autosave PATCH the source event — the clone would
 * silently overwrite the thing it was copied from.
 *
 * Every tier's `serverId` and `version`, for the same reason one level down:
 * a tier carrying the source's id would be an UPDATE of the source's tier,
 * so cloning an event would repriceit.
 *
 * The POSTER stays as a URL. It is a plain column and the copy points at the
 * same stored object, which is safe because nothing here deletes a poster
 * object — but the gallery does NOT come across: an `EventMedia` row points at
 * a stored key, and two events sharing one key means deleting either one's
 * gallery breaks the other's. That is the same reason the old server-side copy
 * skipped media, and it has not changed.
 *
 * THE TITLE IS KEPT EXACTLY. No "Copy of" prefix. It is the same show, and
 * the only place the name has to be distinct is where a buyer would meet both
 * at once — which the backend checks at publish, against the title AND the
 * venue together.
 */
export function cloneDraftFrom(
  event: EventDetail,
  tiers: readonly TicketTier[],
  content: {
    faqs?: readonly { question: string; answer: string }[];
    timeline?: readonly {
      kind: string;
      label: string;
      description: string;
      starts_at: string | null;
    }[];
    slots?: readonly {
      starts_at: string;
      ends_at: string | null;
      label: string;
      event_date?: string | null;
      template_id?: string;
    }[];
    crewIds?: readonly string[];
  },
  organizationIds: readonly string[],
): Draft {
  const base = draftFromEvent(event, tiers, organizationIds);
  return {
    ...base,
    eventId: '',
    version: 0,
    tiers: base.tiers.map((tier) => ({ ...tier, serverId: undefined, version: undefined })),
    pendingSlots: (content.slots ?? []).map((slot) => ({
      tempId: tempId(),
      startsAt: toLocalInput(slot.starts_at),
      endsAt: slot.ends_at ? toLocalInput(slot.ends_at) : '',
      label: slot.label ?? '',
      eventDate: slot.event_date ?? toLocalInput(slot.starts_at).slice(0, 10),
      templateId: slot.template_id ?? '',
    })),
    pendingTimeline: (content.timeline ?? []).map((entry) => ({
      tempId: tempId(),
      kind: entry.kind,
      label: entry.label,
      description: entry.description ?? '',
      startsAt: entry.starts_at ? toLocalInput(entry.starts_at) : '',
    })),
    pendingFaqs: (content.faqs ?? []).map((faq) => ({
      tempId: tempId(),
      question: faq.question,
      answer: faq.answer,
    })),
    // The lineup points at the SAME roster rows. Copying the people would
    // leave an organizer editing one face in four places -- the roster hangs
    // off the organization precisely so it is shared.
    crewIds: [...(content.crewIds ?? [])],
  };
}

export function toIso(local: string): string {
  return local ? new Date(local).toISOString() : '';
}

export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/**
 * Does this event run across more than one calendar day?
 *
 * DERIVED, never stored. There is no `multi_day` column and there must not be
 * one: the two datetimes already say everything, and a flag beside them is a
 * second source of truth that can disagree with the dates it describes. This
 * repo has shipped a control that wrote nowhere three times (`category`, tier
 * `position`, `policies`); adding a draft field with no column is that same
 * shape on purpose rather than by accident.
 *
 * Both halves of a `datetime-local` string are compared on their DATE part
 * only, in the browser's own zone — which is the convention `toIso` and
 * `toLocalInput` already use, and deliberately not the fixed-IST one in
 * `lib/discovery/calendar.ts`. Mixing the two shifts every event by the
 * reader's offset from IST.
 *
 * An event with no end is single-day: the field is optional, and "we do not
 * know when it finishes" is not a claim that it runs for days.
 */
export function spansMultipleDays(startsAt: string, endsAt: string): boolean {
  if (!startsAt || !endsAt) return false;
  return dayPart(startsAt) !== dayPart(endsAt);
}

/** The `YYYY-MM-DD` half of a `datetime-local` value. */
export const dayPart = (local: string): string => local.slice(0, 10);

/** The `HH:mm` half. */
export const timePart = (local: string): string => local.slice(11, 16);

/**
 * Rebuild a `datetime-local` string from its two halves.
 *
 * Returns `''` when either half is missing rather than composing a half-valid
 * string: `"2026-03-14T"` is accepted by neither `new Date()` nor the input,
 * and would render as a silently empty field over a value the organizer
 * believes they set.
 */
export function joinDateTime(day: string, time: string): string {
  if (!day || !time) return '';
  return `${day}T${time}`;
}

/**
 * The end of a ONE-DAY event, given the day it starts and the two clock times.
 *
 * An end time at or before the start time means the event runs PAST MIDNIGHT —
 * a club night from 8 pm to 1 am — so the end falls on the NEXT day. Gluing the
 * end time onto the start's day (as this used to) produced an end before the
 * start, which the form refused with "The end time has to be after the start"
 * and the server with "ends_at must be after starts_at": nightlife, the busiest
 * category on the platform, could not be entered in One day mode at all.
 *
 * An equal time is treated as 24 hours later rather than as an empty event; an
 * organiser who really means "ends when it starts" is not describing an event.
 */
export function endDateTimeFor(day: string, startTime: string, endTime: string): string {
  if (!day || !endTime) return '';
  if (startTime && endTime <= startTime) {
    const next = new Date(`${day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    return joinDateTime(next.toISOString().slice(0, 10), endTime);
  }
  return joinDateTime(day, endTime);
}

/**
 * Minor units back to the MAJOR-unit string the price fields hold.
 *
 * The editors work in rupees because an organizer types 499 and means 499;
 * `toTierInput` multiplies by 100 on the way out. This is the inverse, and it
 * must round-trip exactly or reopening an event and saving it would re-price
 * every tier. Trailing zeros are dropped (`249950` -> `"2499.5"`, not
 * `"2499.50"`) because `Number("2499.5") * 100` is the same paise either way
 * and a field pre-filled with a trailing zero invites somebody to delete it.
 */
/** `{male?, female?}` in minor units from the two rupee fields; `{}` when neither is set. */
export function genderPricesInput(tier: Pick<DraftTier, 'genderMale' | 'genderFemale'>): {
  male?: number;
  female?: number;
} {
  const out: { male?: number; female?: number } = {};
  if (tier.genderMale.trim() !== '' && Number(tier.genderMale) >= 0) {
    out.male = Math.round(Number(tier.genderMale) * 100);
  }
  if (tier.genderFemale.trim() !== '' && Number(tier.genderFemale) >= 0) {
    out.female = Math.round(Number(tier.genderFemale) * 100);
  }
  return out;
}

function toMajorInput(minor: number | null | undefined): string {
  if (minor === null || minor === undefined || Number.isNaN(minor)) return '';
  return String(minor / 100);
}

/** Coordinates arrive as strings from a `DecimalField`; the draft holds numbers. */
function toCoordinate(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Server tier rows as editable draft tiers (also used after seating changes them). */
export function tiersToDraft(tiers: readonly TicketTier[]): DraftTier[] {
  return tiers.map((tier) => ({
    // The server id doubles as the React key: it is stable across renders and
    // unique, which is the whole contract, and it means a hydrated row cannot
    // collide with a locally-added one (`tier-N-random`).
    key: tier.id,
    serverId: tier.id,
    version: tier.version,
    // `available` is quantity − sold − reserved, so the difference is both.
    committed: Math.max(0, tier.quantity - tier.available),
    name: tier.name,
    ticketKind: tier.ticket_kind ?? 'general',
    description: tier.description ?? '',
    extendedDescription: tier.extended_description ?? '',
    perks: tier.perks ?? [],
    slotId: tier.slot_id ?? '',
    // The FACE price, never `effective_price`. A tier inside a live early-bird
    // phase is discounted TODAY; loading the discount into the price field and
    // saving would make the discount permanent and lose the real price.
    price: toMajorInput(tier.price),
    quantity: String(tier.quantity),
    minPerOrder: String(tier.min_per_order ?? 1),
    maxPerOrder: String(tier.max_per_order),
    saleAvailability: tier.sale_start || tier.sale_end ? 'scheduled' : 'immediate',
    saleStart: toLocalInput(tier.sale_start),
    saleEnd: toLocalInput(tier.sale_end),
    presaleStart: toLocalInput(tier.presale_starts_at),
    accessScope: tier.access_scope ?? 'all_dates',
    selectedDates: tier.selected_dates ?? [],
    selectedSlotIds: tier.selected_slot_ids ?? [],
    groupOptions: (tier.group_options ?? []).map((opt) => ({
      id: opt.id,
      people: String(opt.people),
      price: toMajorInput(opt.price_minor),
      quantity: String(opt.quantity),
    })),
    buyerInfo: tier.buyer_info_config
      ? { ...defaultBuyerInfoConfig(), ...tier.buyer_info_config }
      : defaultBuyerInfoConfig(),
    genderMale: toMajorInput(tier.gender_prices?.male),
    genderFemale: toMajorInput(tier.gender_prices?.female),
    // `?? []` is load-bearing: a backend that predates the column sends
    // nothing, and `undefined.map` in the ticket builder is a white screen
    // over a real event.
    groupBands: (tier.group_bands ?? []).map((band, index) => ({
      key: `band-${index}-${band.min_quantity}`,
      minQuantity: String(band.min_quantity),
      // Back to a TOTAL, because that is what the form asks for. The
      // round trip is lossless for every band the form can produce: the
      // stored per-unit price was floored from this same product, so
      // multiplying it back can only differ by the paise that were
      // dropped — and it re-divides to the same figure.
      totalPrice: toMajorInput(band.price_minor * (band.min_quantity || 1)),
      description: band.description ?? '',
    })),
    phases: (tier.phases ?? []).map((phase) => ({
      key: phase.id,
      name: phase.name,
      price: toMajorInput(phase.price),
      endsAt: toLocalInput(phase.ends_at),
      quantity: phase.quantity === null ? '' : String(phase.quantity),
    })),
  }));
}

/**
 * An existing event, as a draft the wizard can edit.
 *
 * ── THE INVERSE OF EVERY MAPPER ABOVE, AND IT HAS TO BE EXACT ────────────
 *
 * `toPatchInput` sends the whole editable surface on every save — it is not a
 * diff. So any field this function fails to carry across is not merely missing
 * from the form: it is BLANKED on the organizer's next keystroke, because the
 * PATCH will faithfully send the empty value the draft was hydrated with. A
 * dropped `place_id` silently unpins the map; a dropped `policies` silently
 * deletes the refund terms.
 *
 * That is why this is a pure function with its own tests rather than something
 * assembled inside a hook: the failure mode is data loss on a screen that
 * looks like it is working.
 *
 * ── TIER ORDER IS LOAD-BEARING ───────────────────────────────────────────
 *
 * The server returns tiers in `position` order and the save writes the array
 * index back as `position`. So the order here IS the organizer's arrangement,
 * and re-sorting it — by price, by name, by anything — would renumber their
 * merchandising the first time they saved.
 */
export function draftFromEvent(
  event: EventDetail,
  tiers: readonly TicketTier[],
  owned: readonly string[],
): Draft {
  const fresh = emptyDraft(resolveOrganizationId(event.organization_id, owned));
  return {
    ...fresh,
    eventId: event.id,
    version: event.version,
    // The event's OWN organization, not the resolver's guess. An event belongs
    // to whoever created it, and `organization_id` is not in the PATCH body —
    // so a mismatch here would only ever mislead the preview.
    organizationId: event.organization_id,
    title: event.title,
    description: event.description ?? '',
    venue: event.venue,
    city: event.city,
    address: event.address ?? '',
    state: event.state ?? '',
    inviteOnly: Boolean(event.invite_only),
    waitlistWhatsapp: Boolean(event.waitlist_whatsapp_enabled),
    accessCode: event.access_code ?? '',
    postalCode: event.postal_code ?? '',
    category: event.category ?? '',
    // BLANK on purpose, and this is the one field that cannot round-trip.
    // `custom_category` is accepted by both event WRITE serializers and is
    // absent from the read ones, so reopening a saved event cannot know which
    // custom category it carries. `toPatchInput` therefore never SENDS a
    // blank one, so a save from this state cannot clear a stored value — see
    // the note there. Exposing it on the read payload is the fix; it is a
    // backend change and is not in this one.
    customCategoryId: '',
    customCategoryLabel: '',
    // EMPTY for an event that already exists: its sessions, running order and
    // lineup live on the server, and the editors read them from there. A
    // staged copy would be a second source of truth for rows that already
    // have ids.
    pendingSlots: [],
    pendingTimeline: [],
    pendingFaqs: [],
    pendingQuestions: [],
    crewIds: [],
    placeId: event.place_id ?? '',
    latitude: toCoordinate(event.latitude),
    longitude: toCoordinate(event.longitude),
    startsAt: toLocalInput(event.starts_at),
    endsAt: toLocalInput(event.ends_at),
    schedule: scheduleConfigToDraft(
      event.schedule_config,
      toLocalInput(event.starts_at),
      toLocalInput(event.ends_at),
    ),
    posterUrl: event.poster_url ?? '',
    shortDescription: event.short_description ?? '',
    // `null` is "not stated" and must stay empty rather than becoming "0",
    // which would be a duration the organizer never claimed.
    durationMinutes: event.duration_minutes === null ? '' : String(event.duration_minutes),
    language: event.language ?? '',
    ageRestriction: event.age_restriction ?? '',
    accessibilityNotes: event.accessibility_notes ?? '',
    policies: (event.policies ?? []).map((policy, index) => ({
      key: `policy-${index}-${policy.title.slice(0, 8)}`,
      title: policy.title,
      body: policy.body,
    })),
    // `?? []` is not decoration: an older API build, or a fixture that predates
    // these columns, hands back `undefined`, and a draft holding `undefined`
    // where the editor expects an array is a white screen over somebody's
    // half-written event.
    highlightsIncluded: event.highlights_included ?? [],
    highlightsExcluded: event.highlights_excluded ?? [],
    guidelines: event.guidelines ?? [],
    eventType: event.event_type ?? '',
    tags: event.tags ?? [],
    seoTitle: event.seo_title ?? '',
    seoDescription: event.seo_description ?? '',
    tiers: tiersToDraft(tiers),
    pendingCoupons: [],
  };
}

/**
 * What `canCreate` is still waiting for, in words — so a panel that needs a
 * saved event can name the missing fields instead of promising "this unlocks in
 * a moment" over a draft that will never save without them.
 */
export function createGaps(draft: Draft): string[] {
  const gaps: string[] = [];
  if (!draft.organizationId) gaps.push('Choose the organisation running it');
  if (!draft.title.trim()) gaps.push('A title');
  if (!draft.venue.trim()) gaps.push('A venue');
  if (!draft.city.trim()) gaps.push('A city');
  if (!draft.startsAt) gaps.push('A start date and time');
  else if (new Date(draft.startsAt) <= new Date()) gaps.push('A start time in the future');
  return gaps;
}

/** True once `POST /events` has everything its serializer requires. */
export function canCreate(draft: Draft): boolean {
  return Boolean(
    draft.organizationId &&
      draft.title.trim() &&
      draft.venue.trim() &&
      draft.city.trim() &&
      draft.startsAt &&
      new Date(draft.startsAt) > new Date(),
  );
}

/**
 * Where the venue is, in the shape the serializer demands: both coordinates or
 * neither.
 *
 * `_validate_coordinate_pair` 400s a lone latitude, and a 400 here is not a
 * cosmetic failure — it is EVERY autosave on the draft refused until somebody
 * clears their browser storage. The venue picker only ever writes the pair, but
 * a draft restored from an older build, or a hand-edited `localStorage`, can
 * hold half of one, so the pair is normalised at the boundary rather than
 * trusted.
 *
 * Re-rounded to 7dp for the same reason: the columns are
 * `DecimalField(decimal_places=7)` and DRF refuses more digits than they hold.
 * The picker already rounds on the way in; this covers everything that did not
 * come from the picker.
 */
function coordinates(draft: Draft): { latitude: number | null; longitude: number | null } {
  const dp7 = (value: number) => Math.round(value * 1e7) / 1e7;
  if (draft.latitude === null || draft.longitude === null) {
    return { latitude: null, longitude: null };
  }
  return { latitude: dp7(draft.latitude), longitude: dp7(draft.longitude) };
}

export function toCreateInput(draft: Draft): CreateEventInput {
  return {
    organization_id: draft.organizationId,
    title: draft.title.trim(),
    description: clampDescription(draft.description),
    venue: draft.venue.trim(),
    city: draft.city.trim(),
    // OMITTED when blank rather than sent as `''`. The server's field is a
    // ChoiceField — strict on write, because an unknown value stored here
    // would be indexed by browse and never matched — and `''` is not one of
    // the choices.
    ...(draft.category ? { category: draft.category } : {}),
    // Guarded on non-empty for the same reason `category` is, and here the
    // reason is DATA LOSS rather than a 400: `toPatchInput` sends the whole
    // editable surface on every save, and `draftFromEvent` cannot rehydrate
    // this field, so an unguarded spread would send `null` on the first
    // autosave after reopening any event and silently detach its category.
    ...(draft.customCategoryId ? { custom_category: draft.customCategoryId } : {}),
    starts_at: toIso(draft.startsAt),
    ends_at: draft.endsAt ? toIso(draft.endsAt) : null,
    schedule_config: draftScheduleToConfig(draft.schedule),
    place_id: draft.placeId,
    ...coordinates(draft),
  };
}

/**
 * The PATCH body.
 *
 * Every content field is sent on every patch, including the empty ones — that
 * is what makes CLEARING a field work. Omitting blanks would mean an organizer
 * who deletes an age restriction sees it reappear on reload, because the
 * serializer treats a missing key as "leave it alone".
 *
 * The venue's place and pin follow the same rule and for the same reason:
 * removing a pin sends `place_id: ''`, `latitude: null`, `longitude: null`
 * together. Omitting them would leave the old pin on the event forever, with
 * the map on the public page still pointing at it.
 */
export function toPatchInput(draft: Draft): UpdateEventInput {
  return {
    version: draft.version,
    title: draft.title.trim(),
    description: clampDescription(draft.description),
    venue: draft.venue.trim(),
    city: draft.city.trim(),
    address: draft.address.trim(),
    state: draft.state.trim(),
    postal_code: draft.postalCode.trim(),
    invite_only: draft.inviteOnly,
    waitlist_whatsapp_enabled: draft.waitlistWhatsapp,
    access_code: draft.accessCode.trim(),
    place_id: draft.placeId,
    ...coordinates(draft),
    starts_at: toIso(draft.startsAt),
    // ── AN END TIME MUST BE CLEARABLE ────────────────────────────────────
    //
    // This was a conditional spread, so a BLANK `endsAt` omitted the key
    // entirely — and the server reads a missing key as "leave it alone". The
    // field is optional and nullable everywhere, `ends_at` is in the editable
    // set and the serializer is `allow_null=True`, so the one thing an
    // organizer could not do was take back an end time they had entered.
    //
    // It only ever bit on EDIT (`toCreateInput` has always sent `null`
    // correctly), which is precisely where somebody clears a field — and the
    // stale value keeps driving the check-in window and the payout date long
    // after it has vanished from the form.
    //
    // `null`, not `''`: the column is a nullable datetime and the serializer
    // refuses a blank string.
    ends_at: draft.endsAt ? toIso(draft.endsAt) : null,
    schedule_config: draftScheduleToConfig(draft.schedule),
    // ── THE PICKER USED TO WRITE NOWHERE ─────────────────────────────────
    // `category` was in the draft, in the model, in the picker, in the
    // server's editable set and in its update serializer — and in neither this
    // function nor `patchFingerprint`. So choosing a category updated the
    // preview, marked the step done, and was never sent: the event stayed
    // uncategorised and appeared under no browse tile, silently, forever.
    //
    // OMITTED when blank rather than sent as `''`, exactly as `toCreateInput`
    // does: the server's field is a strict `ChoiceField` on write, and `''` is
    // not one of the choices, so sending it would turn every autosave on an
    // uncategorised draft into a 400 the organiser cannot act on.
    ...(draft.category ? { category: draft.category } : {}),
    // Guarded on non-empty for the same reason `category` is, and here the
    // reason is DATA LOSS rather than a 400: `toPatchInput` sends the whole
    // editable surface on every save, and `draftFromEvent` cannot rehydrate
    // this field, so an unguarded spread would send `null` on the first
    // autosave after reopening any event and silently detach its category.
    ...(draft.customCategoryId ? { custom_category: draft.customCategoryId } : {}),
    short_description: draft.shortDescription.trim(),
    duration_minutes: draft.durationMinutes ? Number(draft.durationMinutes) : null,
    language: draft.language.trim(),
    age_restriction: draft.ageRestriction.trim(),
    accessibility_notes: draft.accessibilityNotes.trim(),
    // Blank rows are DROPPED rather than sent: the server refuses a policy
    // with an empty half, and an organiser who opened a row and did not fill
    // it in should not have their save fail because of it.
    policies: draft.policies
      .map((policy) => ({ title: policy.title.trim(), body: policy.body.trim() }))
      .filter((policy) => policy.title && policy.body),
    // UNCONDITIONAL, unlike `event_type` below. These lists replace wholesale,
    // so an omitted empty array would mean "leave it alone" — and deleting
    // your last bullet would silently fail to delete it.
    highlights_included: cleanPoints(draft.highlightsIncluded),
    highlights_excluded: cleanPoints(draft.highlightsExcluded),
    guidelines: cleanPoints(draft.guidelines),
    tags: draft.tags,
    // CONDITIONAL, and the asymmetry is the whole point. `event_type` is a
    // ChoiceField; a blank one is refused, so sending `''` on a draft nobody
    // has classified yet would 400 EVERY autosave on that event.
    ...(draft.eventType ? { event_type: draft.eventType } : {}),
    seo_title: draft.seoTitle.trim(),
    seo_description: draft.seoDescription.trim(),
  };
}

/**
 * Trim, drop blanks, collapse duplicates — the same cleaning the server does.
 *
 * Done on the way out as well as on the way in so the FINGERPRINT sees the
 * cleaned value: without it, opening an empty bullet row and closing it again
 * changes the draft, queues a save, and sends a payload identical to the one
 * already stored — a write per keystroke that can never converge.
 */
function cleanPoints(points: string[]): string[] {
  const cleaned: string[] = [];
  for (const point of points) {
    const text = point.trim();
    if (text && !cleaned.includes(text)) cleaned.push(text);
  }
  return cleaned;
}

/** Rupees in the field -> paise on the wire. Money is integer minor units
 *  everywhere in this API, and this is the one place the conversion happens. */
export function toTierInput(tier: DraftTier, position: number): CreateTicketTypeInput {
  const kind = tier.ticketKind ?? 'general';
  const isGroup = kind === 'group_pass';
  const groupOpts = tier.groupOptions ?? [];
  const resolvedGroupOptions = groupOpts.map((opt) => ({
    id: opt.id,
    people: Number(opt.people) || 1,
    price_minor: toMinor(opt.price),
    quantity: Number(opt.quantity) || 1,
  }));
  const resolvedPrice =
    kind === 'free_entry'
      ? 0
      : isGroup && resolvedGroupOptions.length > 0
        ? Math.min(...resolvedGroupOptions.map((opt) => opt.price_minor))
        : Math.round(Number(tier.price) * 100);
  const resolvedQuantity = isGroup ? groupAttendeeCapacity(groupOpts) : Number(tier.quantity);
  const immediate =
    (tier.saleAvailability ?? (tier.saleStart || tier.saleEnd ? 'scheduled' : 'immediate')) ===
    'immediate';
  const scope = tier.accessScope ?? 'all_dates';

  return {
    name: tier.name.trim(),
    ticket_kind: kind,
    position,
    price: resolvedPrice,
    quantity: Math.max(1, resolvedQuantity || 1),
    min_per_order: Number(tier.minPerOrder) || 1,
    max_per_order: Number(tier.maxPerOrder) || 10,
    description: tier.description.trim(),
    extended_description: (tier.extendedDescription ?? '').trim(),
    perks: tier.perks.map((perk) => perk.trim()).filter(Boolean),
    sale_start: !immediate && tier.saleStart ? toIso(tier.saleStart) : null,
    sale_end: !immediate && tier.saleEnd ? toIso(tier.saleEnd) : null,
    presale_starts_at: tier.presaleStart ? toIso(tier.presaleStart) : null,
    access_scope: scope,
    selected_dates: scope === 'selected_dates' ? (tier.selectedDates ?? []) : [],
    selected_slot_ids: scope === 'selected_sessions' ? (tier.selectedSlotIds ?? []) : [],
    buyer_info_config: tier.buyerInfo ?? defaultBuyerInfoConfig(),
    ...(isGroup || tier.serverId ? { group_options: resolvedGroupOptions } : {}),
    gender_prices: genderPricesInput(tier),
    ...(tier.slotId ? { slot_id: tier.slotId } : {}),
    ...(tier.serverId || tier.phases.length ? { phases: tier.phases.map(toPhaseInput) } : {}),
    ...(tier.serverId || tier.groupBands.length
      ? { group_bands: tier.groupBands.map(toGroupBandInput) }
      : {}),
  };
}

/** One band, converted the way the tier's own price is: rupees to paise. */
/**
 * The group total the organizer typed, divided into the per-unit price the
 * money path stores.
 *
 * ── WHY `Math.floor` AND NOT ROUNDING ────────────────────────────────────
 *
 * "₹1,000 for 3" is 333.33 each, and paise do not divide. Rounding UP would
 * charge a group of three ₹1,000.02 — a total one paisa above the one printed
 * on the control they pressed, which is the single thing a group price must
 * never do. Flooring bills ₹999.99 and the organizer is a paisa short on a
 * band they chose the arithmetic of. Same rule as the coupon cap: rounding
 * goes DOWN, always, so a price is never worth more than it says.
 */
export function bandUnitPriceMinor(band: DraftGroupBand): number {
  const people = Number(band.minQuantity) || 0;
  const total = toMinor(band.totalPrice);
  if (people < 1) return 0;
  return Math.floor(total / people);
}

function toGroupBandInput(band: DraftGroupBand): {
  min_quantity: number;
  price_minor: number;
  description: string;
} {
  return {
    min_quantity: Number(band.minQuantity) || 0,
    price_minor: bandUnitPriceMinor(band),
    // `?? ''` on the SAVE path too, not only where it is drawn. `restoreDraft`
    // normalises every stored row now, but this is the write that reaches the
    // money path and it costs nothing to make it independent of that.
    description: (band.description ?? '').trim(),
  };
}

/** One phase, converted the way the tier's own price is: rupees to paise in
 *  MINOR units, blank bounds as explicit nulls. A blank `endsAt` and a blank
 *  `quantity` cannot both happen — `phaseIssues` refuses an unbounded phase
 *  before a save is ever attempted. */
function toPhaseInput(phase: DraftPhase): SalePhaseInput {
  return {
    name: phase.name.trim(),
    price: toMinor(phase.price),
    ends_at: phase.endsAt ? toIso(phase.endsAt) : null,
    quantity: phase.quantity === '' ? null : Number(phase.quantity),
  };
}

/** The fields that, when changed, need a PATCH. Compared as a string so a
 *  keystroke that lands back on the saved value does not queue a save. */
export function patchFingerprint(draft: Draft): string {
  return JSON.stringify([
    draft.title,
    draft.description,
    draft.venue,
    draft.city,
    draft.address,
    draft.state,
    draft.postalCode,
    draft.inviteOnly,
    draft.waitlistWhatsapp,
    draft.accessCode,
    // The pin is part of the PATCH, so it has to be part of the fingerprint —
    // without it, dragging the marker changes nothing the save engine can see
    // and the pin is never sent at all.
    draft.placeId,
    draft.latitude,
    draft.longitude,
    draft.startsAt,
    draft.endsAt,
    draft.schedule,
    draft.shortDescription,
    draft.durationMinutes,
    draft.language,
    draft.ageRestriction,
    draft.accessibilityNotes,
    draft.seoTitle,
    draft.seoDescription,
    // Part of the PATCH, so it has to be part of the fingerprint — without it,
    // choosing a category changes nothing the save engine can see and the
    // field is never sent at all. Same reason the pin is here.
    draft.category,
    draft.customCategoryId,
    // ── `policies` WAS MISSING FROM THIS LIST ────────────────────────────
    //
    // It was in the draft, in the editor, in `toPatchInput` and in the
    // server's editable set — and absent here, which is the one place that
    // decides whether a save is queued at all. So adding, editing or deleting
    // a rule updated the preview, marked the step done and wrote NOTHING; the
    // rules came back on the next reload. This is the THIRD instance of that
    // exact bug (`category` and the tier fields were the first two), which is
    // why the five fields below were added in the same commit rather than on
    // top of an unfixed one.
    draft.policies,
    draft.highlightsIncluded,
    draft.highlightsExcluded,
    draft.guidelines,
    draft.eventType,
    draft.tags,
  ]);
}

export function tierFingerprint(tier: DraftTier, position: number): string {
  return JSON.stringify([
    tier.name,
    tier.ticketKind,
    tier.price,
    tier.quantity,
    tier.minPerOrder,
    tier.maxPerOrder,
    tier.saleAvailability,
    tier.saleStart,
    tier.saleEnd,
    tier.presaleStart,
    tier.genderMale,
    tier.genderFemale,
    tier.description,
    tier.extendedDescription,
    tier.perks,
    tier.accessScope,
    tier.selectedDates,
    tier.selectedSlotIds,
    tier.buyerInfo,
    (tier.groupOptions ?? []).map((opt) => [opt.id, opt.people, opt.price, opt.quantity]),
    position,
    tier.phases.map((phase) => [phase.name, phase.price, phase.endsAt, phase.quantity]),
    tier.groupBands.map((band) => [band.minQuantity, band.totalPrice, band.description]),
  ]);
}

/* ─────────────────────────── live summary ─────────────────────────── */

export type PriceSummary = {
  lowestMinor: number | null;
  highestMinor: number | null;
  averageMinor: number | null;
  capacity: number;
  potentialMinor: number;
};

/**
 * The right panel's price summary.
 *
 * "Revenue potential" is gross — every ticket sold at its listed price. It is
 * labelled that way rather than as "revenue", because the platform fee comes
 * OUT of the total at settlement, and an organizer reading a projected payout
 * off a wizard would be reading the wrong number.
 */
export function priceSummary(tiers: DraftTier[]): PriceSummary {
  const priced = tiers
    .map((tier) => {
      const isGroup = tier.ticketKind === 'group_pass';
      const optPrices = isGroup
        ? (tier.groupOptions ?? [])
            .filter((o) => o.price.trim() !== '' && Number(o.price) >= 0)
            .map((o) => Math.round(Number(o.price) * 100))
        : [];
      const minPrice = isGroup
        ? optPrices.length > 0
          ? Math.min(...optPrices)
          : NaN
        : Math.round(Number(tier.price) * 100);
      const maxPrice = isGroup
        ? optPrices.length > 0
          ? Math.max(...optPrices)
          : NaN
        : Math.round(Number(tier.price) * 100);
      const qty = tierAttendeeCapacity(tier);
      const potential = tierGrossPotentialMinor(tier);
      return { minPrice, maxPrice, qty, potential };
    })
    .filter((entry) => Number.isFinite(entry.minPrice) && entry.minPrice >= 0);

  if (priced.length === 0) {
    return {
      lowestMinor: null,
      highestMinor: null,
      averageMinor: null,
      capacity: 0,
      potentialMinor: 0,
    };
  }
  const capacity = priced.reduce((sum, entry) => sum + (entry.qty || 0), 0);
  const potentialMinor = priced.reduce((sum, entry) => sum + entry.potential, 0);
  return {
    lowestMinor: Math.min(...priced.map((entry) => entry.minPrice)),
    highestMinor: Math.max(...priced.map((entry) => entry.maxPrice)),
    averageMinor: capacity > 0 ? Math.round(potentialMinor / capacity) : null,
    capacity,
    potentialMinor,
  };
}
