'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { fetchEventTiers } from '@/lib/api/events';
import { fetchSeatMap, type SeatMap } from '@/lib/api/seating';
import { checkAccess, type AccessAnswer } from '@/lib/api/access';
import { useAuth } from '@/lib/auth/auth-provider';
import type { Booking, EventDetail, TicketTier } from '@/lib/api/types';
import type { EventQuestion, EventSlot } from '@/lib/api/event-content';
import { answersFor, setAnswer, unansweredRequired } from '@/lib/booking/answers';
import {
  defaultSession,
  groupSessions,
  tiersForSession,
  type Session,
  type SessionDay,
} from '@/lib/event/sessions';
import {
  MAX_SEATS_PER_BOOKING,
  SEATS_PARAM,
  SELECTION_PARAM,
  SESSION_PARAM,
  type Gender,
  type Selection,
  type SelectionTotals,
  parseSeatIds,
  parseSelection,
  serialiseSeatIds,
  standingSeatIds,
  serialiseSelection,
  setQuantity as setQuantityIn,
  quantityFor,
  totalsFor,
} from '@/lib/booking/selection';
import {
  type SeatGenderOverrides,
  parseSeatGenders,
  seatGenderFor,
  serialiseSeatGenders,
  withSeatGender,
} from '@/lib/booking/seat-gender';
import { type StepId, currentStep } from '@/lib/booking/steps';

/**
 * One source of truth for the whole funnel.
 *
 * Four screens read the same three things — the event, what's been chosen, and
 * the booking once it exists — so they live here rather than being re-derived
 * per page. That's what lets the summary card keep its identity across steps
 * instead of being rebuilt (and re-animated from scratch) on each navigation.
 *
 * THE SELECTION IS THE URL. `setSelection` rewrites the query string with
 * `replaceState`, which keeps a chosen basket shareable and refresh-proof
 * without adding a history entry per quantity tap — twenty taps on a stepper
 * should not cost twenty presses of Back.
 *
 * INVENTORY IS NEVER CACHED, same rule as the event page: seeded from the
 * server's `no-store` read, then re-verified in the browser and re-checked when
 * the tab regains focus. Someone can sit on the ticket picker for ten minutes;
 * the numbers they're choosing against have to still be true when they press
 * Continue, and the backend re-checks under a row lock regardless.
 */

type BookingContextValue = {
  event: EventDetail;
  tiers: TicketTier[];
  tiersLoading: boolean;
  selection: Selection;
  totals: SelectionTotals;
  /** Takes an updater, like `setState` — see `liveSelection` for why. */
  setQuantity: (
    tierId: string,
    update: (current: number) => number,
    gender?: Gender,
    optionId?: string,
  ) => void;
  /** The access code typed for a pre-sale / invite-only event (in the URL as `access=`). */
  accessCode: string;
  setAccessCode: (code: string) => void;
  /** The server's answer about access; null until asked or when the event needs none. */
  access: AccessAnswer | null;
  accessLoading: boolean;
  /** For a seated order: the one gender declared for every seat (URL `sg=`). */
  seatGender: Gender | undefined;
  /** Sets the gender for EVERY seat and clears per-seat choices (URL `sg=`). */
  setSeatGender: (gender: Gender | undefined) => void;
  /** Per-seat choices over the default (URL `sgo=`); see `lib/booking/seat-gender`. */
  seatGenderOverrides: SeatGenderOverrides;
  /** Prices ONE seat at a gender (`undefined` = standard), leaving the others alone. */
  setSeatGenderFor: (seatId: string, gender: Gender | undefined) => void;
  clearSelection: () => void;
  /** Assigned seating: the live seat map, null for general admission. */
  seatMap: SeatMap | null;
  seatMapLoading: boolean;
  /** The chosen seat ids (also in the URL as `seats=`). */
  seatIds: string[];
  /** Select / deselect one seat. Ignored when the seat is not available. */
  toggleSeat: (seatId: string) => void;
  /** The created booking, once the review step has reserved inventory. */
  booking: Booking | null;
  /**
   * The selection signature `booking` was reserved FOR — `''` when unknown
   * (a booking adopted from elsewhere, e.g. the confirmation screen's poll).
   *
   * ── WHY THIS IS HELD BESIDE THE BOOKING RATHER THAN DERIVED ─────────────
   *
   * The review screen has to answer one question every render: "is the hold I
   * am about to charge for the order the URL is describing?" It used to answer
   * it by comparing `booking.items` to the selection — and `POST /bookings`
   * returned the SUMMARY serializer, which carries no items, so the comparison
   * silently evaluated false and the screen rendered a mismatch. Measured on
   * the live site: line items followed the current selection while the fee and
   * the total followed the PREVIOUS one, one step behind on every quantity
   * change.
   *
   * The endpoint returns its items now, but a guard that depends on the shape
   * of a payload is a guard that a serializer change can switch off again
   * without anything failing. This is the signature the client itself sent,
   * recorded at the moment it sent it, so the comparison cannot be defeated by
   * what comes back.
   *
   * It is ONE piece of state with the booking (see `reservation` below), not a
   * second `useState`, because two setters is exactly how a booking and its
   * signature drift apart.
   */
  reservedFor: string;
  setBooking: (booking: Booking | null, reservedFor?: string) => void;
  /** The public Razorpay key that came back with the order; '' when unset. */
  paymentKeyId: string;
  setPaymentKeyId: (key: string) => void;
  /**
   * Which provider created the order — `'razorpay'` or `'fake'`, as the server
   * named it; '' before the booking exists.
   *
   * Carried separately from the key because they answer different questions,
   * and treating an empty key as "no real provider" is precisely the bug that
   * put a live Pay button in front of a fake order id. See
   * lib/booking/payment-provider.ts.
   */
  paymentProvider: string;
  setPaymentProvider: (provider: string) => void;
  /**
   * Every gateway this deployment offers, as the server listed them on the
   * create response. `[]` before the booking exists.
   *
   * It comes from the SERVER rather than an env var for the same reason
   * `paymentProvider` does: which gateways are usable depends on which
   * credentials are configured, and the browser cannot see those. A frontend
   * list would eventually draw a logo for a gateway the backend had dropped —
   * a control that fails at the press, on the checkout.
   */
  availableProviders: string[];
  setAvailableProviders: (providers: string[]) => void;
  step: StepId;
  /**
   * False on the first screen of a session, true after any step change.
   *
   * Entrance animations key off this. An element that starts at `opacity: 0` is
   * NOT eligible to be the Largest Contentful Paint, so fading the first step in
   * made the whole page's content ineligible until hydration finished — LCP
   * measured 4.9s on a throttled profile for content that had actually painted
   * at 1.7s. Transitions belong BETWEEN steps, not on arrival.
   */
  hasNavigated: boolean;
  /** The current query string, so links between steps keep the basket. */
  query: string;

  // ── SESSIONS ────────────────────────────────────────────────────────────
  /** Grouped by day, empty for the single-show events that are most of them. */
  sessionDays: SessionDay[];
  /** The chosen showtime, or `null` when the event runs once. */
  session: Session | null;
  /**
   * Choose a showtime. CLEARS THE SELECTION, because the previous session's
   * tier ids do not exist in the new one — and `totalsFor` silently drops a
   * tier id it cannot resolve, so a stale basket would quietly empty rather
   * than error.
   */
  setSession: (session: Session) => void;
  /** The tiers belonging to the chosen session — what the picker renders. */
  sessionTiers: TicketTier[];

  // ── THE QUESTIONNAIRE ───────────────────────────────────────────────────
  /** What the organiser asks before somebody books. Empty for most events. */
  questions: EventQuestion[];
  /** The answers held for this checkout, as `{question_id: answer}`. */
  answers: Record<string, string>;
  /** Record one answer. Persisted per event so it survives the navigation. */
  answerQuestion: (questionId: string, answer: string) => void;
  /**
   * The REQUIRED questions still unanswered. Non-empty blocks Checkout — the
   * server refuses the reserve anyway, and finding that out on the screen
   * after the one holding the form is a dead end.
   */
  unanswered: EventQuestion[];
};

const BookingContext = React.createContext<BookingContextValue | null>(null);

const TIERS_REFRESH_MS = 60_000;

export function BookingProvider({
  event,
  initialTiers,
  slots = [],
  questions = [],
  children,
}: {
  event: EventDetail;
  initialTiers: TicketTier[];
  slots?: EventSlot[];
  questions?: EventQuestion[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const searchParams = useSearchParams();

  const tiersQuery = useQuery({
    queryKey: ['event-tiers', event.id],
    queryFn: () => fetchEventTiers(event.id),
    initialData: { data: initialTiers },
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: TIERS_REFRESH_MS,
  });
  // Memoised, because the `?? []` fallback would otherwise be a fresh array on
  // every render and invalidate every memo downstream — including the one that
  // keeps the ticket cards from re-rendering on each quantity tap.
  const tiers = React.useMemo(() => tiersQuery.data?.data ?? [], [tiersQuery.data]);

  // ── ASSIGNED SEATING ───────────────────────────────────────────────────
  //
  // Seat availability is fetched live and never cached (same rule as tiers).
  // For a seated event the basket is DERIVED from the chosen seats — grouped by
  // the section's own ticket type — so totals, review and the idempotency key
  // keep working off one `Selection` shape, with the seat ids riding on it.
  const seated = Boolean(event.seating_enabled);
  const seatQuery = useQuery({
    queryKey: ['event-seats', event.id],
    queryFn: () => fetchSeatMap(event.id),
    enabled: seated,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: TIERS_REFRESH_MS,
  });
  const seatMap = seated ? (seatQuery.data ?? null) : null;

  const seatParam = searchParams?.get(SEATS_PARAM);
  const seatIds = React.useMemo(() => {
    // Seats gone or taken since the link was made are dropped on the PICKER
    // only — on review they read as held (by this very booking).
    return standingSeatIds(
      parseSeatIds(seatParam),
      seatMap?.seats ?? null,
      currentStep(pathname) === 'booking',
    );
  }, [seatParam, seatMap, pathname]);

  const rawSeatGender = searchParams?.get('sg');
  const seatGender: Gender | undefined =
    rawSeatGender === 'male' || rawSeatGender === 'female' ? rawSeatGender : undefined;
  const rawSeatOverrides = searchParams?.get('sgo');
  const seatGenderOverrides = React.useMemo(
    () => parseSeatGenders(rawSeatOverrides),
    [rawSeatOverrides],
  );
  const tierById = React.useMemo(() => new Map(tiers.map((tier) => [tier.id, tier])), [tiers]);
  const tierQuery = searchParams?.get(SELECTION_PARAM);
  const selection = React.useMemo<Selection>(() => {
    if (!seated) return parseSelection(tierQuery);
    if (!seatMap) return [];
    const bySeat = new Map(seatMap.seats.map((seat) => [seat.id, seat]));
    const tierOfSection = new Map(seatMap.sections.map((sec) => [sec.id, sec.ticket_type_id]));
    // One line per (section, gender): a single order can mix prices, so each
    // seat is priced at ITS gender — its own choice, else the order's default —
    // and only where that section actually has a price for it.
    const lines = new Map<string, { tierId: string; gender?: Gender; ids: string[] }>();
    for (const id of seatIds) {
      const seat = bySeat.get(id);
      const tierId = seat ? tierOfSection.get(seat.section_id) : undefined;
      if (!tierId) continue;
      const wanted = seatGenderFor(id, seatGender, seatGenderOverrides);
      const gender =
        wanted && tierById.get(tierId)?.gender_prices?.[wanted] !== undefined ? wanted : undefined;
      const key = `${tierId}:${gender ?? ''}`;
      const line = lines.get(key) ?? { tierId, gender, ids: [] };
      line.ids.push(id);
      lines.set(key, line);
    }
    return [...lines.values()].map(({ tierId, gender, ids }) =>
      gender
        ? { tierId, quantity: ids.length, seatIds: ids, gender }
        : { tierId, quantity: ids.length, seatIds: ids },
    );
  }, [seated, seatMap, seatIds, tierQuery, seatGender, seatGenderOverrides, tierById]);

  /**
   * The hold and what it was reserved for, as ONE value.
   *
   * A hold exists only while the review screen is open — the picker cancels any
   * it finds on arrival, because holding stock while somebody is still choosing
   * tiers is precisely what this funnel reserves late to avoid.
   */
  const [reservation, setReservation] = React.useState<{
    booking: Booking | null;
    reservedFor: string;
  }>({ booking: null, reservedFor: '' });
  const booking = reservation.booking;
  const reservedFor = reservation.reservedFor;
  const setBooking = React.useCallback((next: Booking | null, forSelection = '') => {
    setReservation({ booking: next, reservedFor: next ? forSelection : '' });
  }, []);
  const [paymentKeyId, setPaymentKeyId] = React.useState('');
  const [paymentProvider, setPaymentProvider] = React.useState('');
  const [availableProviders, setAvailableProviders] = React.useState<string[]>([]);

  const step = currentStep(pathname);
  const firstStep = React.useRef(step);
  const [hasNavigated, setHasNavigated] = React.useState(false);
  React.useEffect(() => {
    if (step !== firstStep.current) setHasNavigated(true);
  }, [step]);

  /**
   * The selection as the URL has it RIGHT NOW, not as of the last render.
   *
   * `selection` above comes from `useSearchParams`, which only updates once
   * React re-renders — so two taps on "+" inside one frame would both read
   * quantity 0 and both write 1, and the second tap would vanish. Writes read
   * the address bar (which `replaceState` below updates synchronously); renders
   * keep using `selection`.
   */
  const liveSelection = React.useCallback(
    () => parseSelection(new URLSearchParams(window.location.search).get(SELECTION_PARAM)),
    [],
  );

  const writeSelection = React.useCallback(
    (next: Selection) => {
      const params = new URLSearchParams(window.location.search);
      const encoded = serialiseSelection(next);
      if (encoded) params.set(SELECTION_PARAM, encoded);
      else params.delete(SELECTION_PARAM);
      const query = params.toString();
      window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
      // `replaceState` alone doesn't tell Next's router the params changed, so
      // nothing re-renders. `refresh()` would round-trip the server; instead the
      // provider re-reads on the next render, which `router.replace` triggers
      // with `scroll: false` so the page doesn't jump on every tap.
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  const setQuantity = React.useCallback(
    (tierId: string, update: (current: number) => number, gender?: Gender, optionId?: string) => {
      const current = liveSelection();
      const existing = quantityFor(current, tierId, gender, optionId);
      writeSelection(setQuantityIn(current, tierId, update(existing), gender, optionId));
    },
    [liveSelection, writeSelection],
  );

  /** Write one query param without touching the others, from the live address bar. */
  const writeParam = React.useCallback(
    (key: string, value: string | null) => {
      const params = new URLSearchParams(window.location.search);
      if (value) params.set(key, value);
      else params.delete(key);
      const query = params.toString();
      window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  const accessCode = (searchParams?.get('access') ?? '').slice(0, 32);
  const setAccessCode = React.useCallback(
    (code: string) => writeParam('access', code.trim() || null),
    [writeParam],
  );
  const setSeatGender = React.useCallback(
    (gender: Gender | undefined) => {
      // "Apply to all": a per-seat choice made earlier must not outlive it.
      const params = new URLSearchParams(window.location.search);
      params.delete('sgo');
      if (gender) params.set('sg', gender);
      else params.delete('sg');
      const query = params.toString();
      window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router],
  );
  const setSeatGenderFor = React.useCallback(
    (seatId: string, gender: Gender | undefined) => {
      const current = parseSeatGenders(new URLSearchParams(window.location.search).get('sgo'));
      const next = serialiseSeatGenders(withSeatGender(current, seatId, gender));
      writeParam('sgo', next || null);
    },
    [writeParam],
  );

  // Does the server think this person has early or invited access? Asked only for
  // an event that has a pre-sale tier or is invite-only, and again when the code
  // or the signed-in person changes. The booking decides again regardless.
  const { status: authStatus } = useAuth();
  const needsAccess =
    Boolean(event.invite_only) || initialTiers.some((tier) => Boolean(tier.presale_starts_at));
  const accessQuery = useQuery({
    queryKey: ['event-access', event.id, accessCode, authStatus],
    queryFn: () => checkAccess(event.id, accessCode),
    enabled: needsAccess && authStatus !== 'unknown',
    staleTime: 30_000,
    retry: false,
  });
  const access = needsAccess ? (accessQuery.data ?? null) : null;

  const writeSeats = React.useCallback(
    (ids: string[]) => {
      const params = new URLSearchParams(window.location.search);
      if (ids.length) params.set(SEATS_PARAM, serialiseSeatIds(ids));
      else params.delete(SEATS_PARAM);
      const query = params.toString();
      window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  const toggleSeat = React.useCallback(
    (seatId: string) => {
      // Read the address bar, not the render, so two quick taps both land.
      const current = parseSeatIds(new URLSearchParams(window.location.search).get(SEATS_PARAM));
      if (current.includes(seatId)) return writeSeats(current.filter((id) => id !== seatId));
      if (current.length >= MAX_SEATS_PER_BOOKING) return;
      writeSeats([...current, seatId]);
    },
    [writeSeats],
  );

  const clearSelection = React.useCallback(() => {
    if (seated) writeSeats([]);
    writeSelection([]);
  }, [seated, writeSeats, writeSelection]);

  // ── THE CHOSEN SHOWTIME ────────────────────────────────────────────────
  //
  // A SEPARATE URL PARAM, never a field on `Selection`, and the reason is the
  // money path. `selectionSignature` feeds `idempotencyKeyFor` and is compared
  // against `bookingItemsSignature`, which is built from server items that can
  // never carry a slot — so a session inside the selection would make every
  // live reservation compare as STALE, which the review screen answers by
  // cancelling and re-reserving. This is the same split the date filters make
  // between a named window and a chosen range.
  const sessionDays = React.useMemo(() => groupSessions(slots, tiers), [slots, tiers]);

  const session = React.useMemo(() => {
    if (!sessionDays.length) return null;
    const requested = searchParams?.get(SESSION_PARAM);
    const all = sessionDays.flatMap((day) => day.sessions);
    // An unknown id falls back to the default rather than 404ing the screen:
    // these arrive in links people share, and a retired showtime should show
    // the next one rather than an empty checkout.
    return all.find((candidate) => candidate.slot.id === requested) ?? defaultSession(sessionDays);
  }, [sessionDays, searchParams]);

  const setSession = React.useCallback(
    (next: Session) => {
      const params = new URLSearchParams(window.location.search);
      params.set(SESSION_PARAM, next.slot.id);
      // The basket SURVIVES the switch: one order may span several days. Tier
      // ids are session-specific, so what was chosen for another day stays
      // addressable by its own tier id, and `totals` resolves against ALL of the
      // event's tiers rather than the visible session's.
      const query = params.toString();
      window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  // ── THE QUESTIONNAIRE ─────────────────────────────────────────────────
  //
  // Held in `sessionStorage` rather than the URL: a dietary requirement is
  // free text with commas and newlines in it, and the selection's own encoding
  // is a comma/colon scheme that would have to grow escaping. Read into state
  // AFTER mount, because the server has no `sessionStorage` and reading during
  // render is a hydration mismatch.
  const [answers, setAnswers] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    setAnswers(answersFor(event.id));
  }, [event.id]);

  const answerQuestion = React.useCallback(
    (questionId: string, answer: string) => {
      setAnswer(event.id, questionId, answer);
      setAnswers((current) => ({ ...current, [questionId]: answer }));
    },
    [event.id],
  );

  const unanswered = React.useMemo(
    () => unansweredRequired(questions, answers),
    [questions, answers],
  );

  // What the picker renders. For a single-show event this is every tier, which
  // is exactly the behaviour the funnel had before sessions were wired up.
  const sessionTiers = React.useMemo(
    () => (session ? tiersForSession(tiers, session.slot.id) : tiers),
    [session, tiers],
  );

  const totals = React.useMemo(
    () => totalsFor(selection, tiers, { hasAccess: Boolean(access?.granted) }),
    [selection, tiers, access?.granted],
  );

  const value = React.useMemo<BookingContextValue>(
    () => ({
      event,
      tiers,
      tiersLoading: tiersQuery.isPending,
      selection,
      totals,
      setQuantity,
      accessCode,
      setAccessCode,
      access,
      accessLoading: needsAccess && accessQuery.isPending && authStatus !== 'unknown',
      seatGender,
      setSeatGender,
      seatGenderOverrides,
      setSeatGenderFor,
      clearSelection,
      seatMap,
      seatMapLoading: seated && seatQuery.isPending,
      seatIds,
      toggleSeat,
      booking,
      reservedFor,
      setBooking,
      paymentKeyId,
      setPaymentKeyId,
      paymentProvider,
      setPaymentProvider,
      availableProviders,
      setAvailableProviders,
      step,
      hasNavigated,
      query: searchParams?.toString() ?? '',
      sessionDays,
      session,
      setSession,
      sessionTiers,
      questions,
      answers,
      answerQuestion,
      unanswered,
    }),
    [
      event,
      tiers,
      tiersQuery.isPending,
      selection,
      totals,
      setQuantity,
      accessCode,
      setAccessCode,
      access,
      needsAccess,
      accessQuery.isPending,
      authStatus,
      seatGender,
      setSeatGender,
      seatGenderOverrides,
      setSeatGenderFor,
      clearSelection,
      seatMap,
      seated,
      seatQuery.isPending,
      seatIds,
      toggleSeat,
      booking,
      reservedFor,
      setBooking,
      paymentKeyId,
      paymentProvider,
      availableProviders,
      step,
      hasNavigated,
      searchParams,
      sessionDays,
      session,
      setSession,
      sessionTiers,
      questions,
      answers,
      answerQuestion,
      unanswered,
    ],
  );

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>;
}

export function useBooking(): BookingContextValue {
  const value = React.useContext(BookingContext);
  if (!value) throw new Error('useBooking must be used inside <BookingProvider>');
  return value;
}
