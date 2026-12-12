'use client';

import * as React from 'react';
import { Check, ChevronUp, Minus, Plus } from 'lucide-react';
import { PhaseBadge, PhaseNotes } from '@/components/pricing/sale-phase';
import type { TicketTier } from '@/lib/api/types';
import { presaleState, tierBuyable } from '@/lib/booking/access';
import {
  genderUnitPrice,
  type Gender,
  quantityFor,
  tierQuantityFor,
} from '@/lib/booking/selection';
import { formatFromPrice } from '@/lib/discovery/format';
import {
  eligibleBands,
  groupBandAt,
  nextGroupBand,
  unitPriceAt,
  unitPriceFor,
} from '@/lib/discovery/tiers';
import { cn } from '@/lib/utils/cn';
import { useBooking } from './booking-context';
import { pricingSchedule } from '@/lib/booking/pricing-schedule';
import { FEW_LEFT } from '@/lib/event/sessions';

/**
 * Choosing tickets.
 *
 * ── ONE CARD OF ROWS, NOT A STACK OF CARDS ────────────────────────────────
 *
 * Every tier used to be its own bordered card with its own padding, shadow rung
 * and internal divider — four tiers filled a phone screen and a half, so
 * comparing the second against the fourth meant scrolling between them. They
 * are rows in one card now, separated by hairlines: name and price on the left,
 * the control on the right, four of them visible at once.
 *
 * That is a density change, not a content one. Everything a row EARNED is still
 * on it and still earned:
 *
 * BADGES ARE EARNED, NOT ASSIGNED. "Best value" goes to the tier with the
 * lowest price per ticket that is actually buyable — arithmetic, not marketing
 * — and "Selling fast" only appears when a tier is genuinely near the end of
 * its stock. Neither is decorative, because the moment one of them is, none of
 * them are believed.
 *
 * A LIVE SALE PHASE PRICES THE ROW. The price shown is `effective_price` — what
 * the reserve will actually be billed — with the face price struck through
 * beside it and the phase's own name on a pill, so a total lower than the list
 * price explains itself.
 *
 * SOLD-OUT TIERS STAY VISIBLE and disabled. Knowing the ₹499 tier is gone is
 * what makes the ₹1,099 one make sense; hiding it just makes the event look
 * expensive. The row is dimmed by TEXT TOKEN rather than by `opacity` on the
 * whole row — compositing `--muted-foreground` down lands around 2.9:1 on
 * white, a contrast failure that dark theme happens to hide.
 *
 * ── ADD, THEN A STEPPER ───────────────────────────────────────────────────
 *
 * A minus that cannot go below zero is a control doing nothing beside a number
 * it cannot change, on every tier the buyer has not chosen. One `Add` pill says
 * what the row is FOR; the stepper replaces it once there is a quantity to
 * step, at the same height, so the touch target does not move under the thumb.
 */

/**
 * At or below this many left, a tier is genuinely close to gone.
 *
 * IMPORTED from `lib/event/sessions`, not declared here. The two used to be
 * independent constants with the same value, and that module's header requires
 * them to agree — otherwise a session chip reads "8 left" above tier rows
 * carrying no "Selling fast" badge, or the reverse, and the page contradicts
 * itself about urgency on the screen where somebody is deciding.
 */
const SELLING_FAST_AT = FEW_LEFT;

export function TierPicker({ className }: { className?: string }) {
  // `sessionTiers`, NOT `tiers`. For a single-show event they are the same
  // list; for a multi-session one, `tiers` holds every showtime's rows at once,
  // so "Gold" at 18:00 and "Gold" at 21:00 would render as two identical lines
  // distinguished only by whatever the organiser typed into `name`.
  const { sessionTiers: tiers, sessionDays, selection, setQuantity, access } = useBooking();
  const hasAccess = Boolean(access?.granted);

  const buyable = tiers.filter((tier) => tier.is_on_sale && tier.available > 0);
  // Compared on what a buyer would actually PAY, not on the face price — with a
  // phase running they are different numbers, and a "Best value" badge on the
  // tier that is not the cheapest one on the screen is the badge that stops all
  // of them being believed.
  const bestValueId =
    buyable.length > 1
      ? [...buyable].sort((a, b) => unitPriceFor(a) - unitPriceFor(b))[0]?.id
      : undefined;

  if (!tiers.length) {
    // TWO EMPTY STATES, because they mean different things and send somebody
    // in opposite directions. With sessions on screen, "this event has no
    // tickets" is false and would send a reader away from an event whose other
    // showtimes are on sale.
    return (
      <p className="rounded-2xl border border-dashed border-border p-card-lg text-body-sm text-muted-foreground">
        {sessionDays.length > 0
          ? 'No tickets are listed for this session yet. Try another showtime.'
          : "Ticket tiers for this event haven't been published yet."}
      </p>
    );
  }

  return (
    <ul aria-label="Ticket types" className={cn('flex flex-col gap-3', className)}>
      {tiers.map((tier) => (
        <li key={tier.id} className="overflow-hidden rounded-3xl border border-border bg-surface">
          <TierRow
            tier={tier}
            bestValue={tier.id === bestValueId}
            quantity={tierQuantityFor(selection, tier.id)}
            hasAccess={hasAccess}
            onChange={(update) => setQuantity(tier.id, update)}
            onGenderChange={(gender, update) => setQuantity(tier.id, update, gender)}
            genderQuantity={(gender) => quantityFor(selection, tier.id, gender)}
            onOptionChange={(optionId, update) => setQuantity(tier.id, update, undefined, optionId)}
            optionQuantity={(optionId) => quantityFor(selection, tier.id, undefined, optionId)}
          />
        </li>
      ))}
    </ul>
  );
}

function TierRow({
  tier,
  bestValue,
  quantity,
  hasAccess,
  onChange,
  onGenderChange,
  genderQuantity,
  onOptionChange,
  optionQuantity,
}: {
  tier: TicketTier;
  bestValue: boolean;
  quantity: number;
  hasAccess: boolean;
  onChange: (next: (current: number) => number) => void;
  onGenderChange: (gender: Gender | undefined, next: (current: number) => number) => void;
  genderQuantity: (gender: Gender | undefined) => number;
  onOptionChange: (optionId: string, next: (current: number) => number) => void;
  optionQuantity: (optionId: string) => number;
}) {
  const soldOut = tier.available <= 0;
  const buyable = tierBuyable(tier, hasAccess);
  const disabled = soldOut || !buyable;
  const pre = presaleState(tier);
  const groupPass = tier.ticket_kind === 'group_pass' && (tier.group_options?.length ?? 0) > 0;
  const genderPriced =
    tier.gender_prices?.male !== undefined || tier.gender_prices?.female !== undefined;
  const selected = quantity > 0;
  const max = Math.max(Math.min(tier.max_per_order, tier.available), 0);
  const sellingFast = !soldOut && tier.available <= SELLING_FAST_AT;
  const groupId = `tier-${tier.id}`;
  const phase = tier.current_phase;
  // QUANTITY-AWARE. `unitPriceFor` is phase-only, so on a tier with group
  // bands it would show the face price beside a subtotal computed at the
  // discounted one — the row contradicting itself. At quantity 0 this is the
  // single-ticket price, which is the right thing to advertise.
  const unitPrice = unitPriceAt(tier, Math.max(quantity, 1));
  const band = groupBandAt(tier, quantity);
  const upsell = nextGroupBand(tier, quantity);

  // Every secondary fact about the row, so the common case — a name, a price
  // and a button, which is what most tiers are — stays two lines tall.
  const badges = (
    <>
      {phase ? <PhaseBadge name={phase.name} /> : null}
      {bestValue ? (
        <span className="rounded-full bg-nav-active px-2 py-0.5 text-caption text-nav-active-foreground">
          Best value
        </span>
      ) : null}
      {sellingFast ? (
        <span className="rounded-full bg-warning-subtle px-2 py-0.5 text-caption text-warning-subtle-foreground">
          Selling fast
        </span>
      ) : null}
      {soldOut ? (
        <span className="rounded-full bg-destructive-subtle px-2 py-0.5 text-caption text-destructive-subtle-foreground">
          Sold out
        </span>
      ) : null}
    </>
  );

  return (
    <div
      role="group"
      aria-labelledby={`${groupId}-name`}
      className={cn('flex flex-wrap items-start gap-x-4 gap-y-1 p-card', disabled && 'bg-sunken')}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3
            id={`${groupId}-name`}
            className={cn(
              'text-body font-semibold text-foreground',
              // Dimmed by TOKEN, never by opacity on the row — see the note above.
              soldOut && 'text-muted-foreground',
            )}
          >
            {tier.name}
          </h3>
          {badges}
        </div>

        <p className="flex flex-wrap items-baseline gap-2">
          <span
            className={cn(
              'text-body font-semibold tabular-nums text-foreground',
              soldOut && 'text-muted-foreground line-through',
            )}
          >
            {formatFromPrice(unitPrice)}
          </span>
          {/* The face price, struck, only while a phase is actually off it. A
              sold-out tier already strikes the price for a different reason, so
              this would be two strikes saying two different things. */}
          {phase && !soldOut ? (
            <span className="text-caption tabular-nums text-muted-foreground line-through">
              {formatFromPrice(tier.price)}
            </span>
          ) : null}
          {/* Only once there is arithmetic worth showing. At quantity 1 the
              subtotal IS the price already on this line, so printing it again
              is a row that repeats itself. */}
          {quantity > 1 && !genderPriced ? (
            <span className="text-caption tabular-nums text-muted-foreground">
              × {quantity} = {formatFromPrice(unitPrice * quantity)}
            </span>
          ) : null}
        </p>

        {/* ── GROUP PRICING ────────────────────────────────────────────────
            Absent entirely for a tier with no bands, which is nearly all of
            them.

            The UPSELL is the reason bands are shown at all: "2 more for ₹400
            each" is a reason to add a ticket, where a discount only revealed
            once you already qualify is one most buyers never find. It is
            suppressed when it would not actually save anything — including
            when an active sale phase already beats it, because telling
            somebody to buy two more tickets for a worse price is the one thing
            this line must never do (see `nextGroupBand`). */}
        {band && !soldOut && band.price_minor < unitPriceFor(tier) ? (
          <p className="text-caption text-success-subtle-foreground">
            Group price applied — {formatFromPrice(band.price_minor)} each for {band.min_quantity}+
          </p>
        ) : upsell && !disabled ? (
          <p className="text-caption text-muted-foreground">
            Add {upsell.min_quantity - quantity} more for {formatFromPrice(upsell.price_minor)} each
          </p>
        ) : null}

        {/* ── EVERYTHING BELOW IS CONDITIONAL, AND USUALLY ABSENT ──────────
            A tier that is on sale, in stock and self-describing renders none of
            it, which is what keeps the list four rows to a screen. */}
        {disabled || tier.available <= SELLING_FAST_AT || tier.max_per_order < tier.available ? (
          <p className="text-caption text-muted-foreground">
            {soldOut
              ? 'No tickets left in this tier'
              : !buyable
                ? pre === 'open'
                  ? 'Pre-sale is open — enter your access code to buy'
                  : pre === 'upcoming'
                    ? `Pre-sale opens ${formatPresale(tier.presale_starts_at)} for people with a code`
                    : 'Not on sale yet'
                : tier.available <= SELLING_FAST_AT
                  ? `Only ${tier.available} left · up to ${tier.max_per_order} per order`
                  : `Up to ${tier.max_per_order} per order`}
          </p>
        ) : null}

        {/* Not on a tier nobody can buy: `remaining` counts seats inside the
            phase's threshold and `available` counts stock, so a sold-out tier
            can still have phase seats left — and "Only 3 left at this price"
            under "No tickets left in this tier" is a contradiction. */}
        {phase && !disabled ? <PhaseNotes phase={phase} nextPrice={tier.next_price} /> : null}

        {/* ── WHAT THE TIER IS ────────────────────────────────────────────
            The organiser writes `description` and `perks`. A ticket here is not
            exchangeable, so buying the wrong tier is the most expensive mistake
            available on this platform, and "Male Entry" against "Meet and
            Greet" is not enough to tell two apart. Blank is the norm and stays
            absent — an empty line under every row is worse than none. */}
        {tier.description || tier.perks.length ? (
          <TierDetails>
            {tier.description ? (
              <p className="text-body-sm text-muted-foreground">{tier.description}</p>
            ) : null}
            {tier.perks.length ? (
              <ul className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                {tier.perks.map((perk) => (
                  <li
                    key={perk}
                    className="inline-flex items-center gap-1 text-caption text-muted-foreground"
                  >
                    <Check className="size-3 shrink-0 text-success-subtle-foreground" aria-hidden />
                    {perk}
                  </li>
                ))}
              </ul>
            ) : null}
          </TierDetails>
        ) : null}

        {groupPass ? (
          <GroupPassChoices
            tier={tier}
            disabled={disabled}
            quantityOf={optionQuantity}
            onChange={onOptionChange}
          />
        ) : null}

        {genderPriced ? (
          <GenderChoices
            tier={tier}
            disabled={disabled}
            max={max}
            total={quantity}
            quantityOf={genderQuantity}
            onChange={onGenderChange}
          />
        ) : null}
      </div>

      <div className="shrink-0 pt-0.5">
        {genderPriced || groupPass ? null : selected ? (
          <Stepper
            label={tier.name}
            value={quantity}
            max={max}
            disabled={disabled}
            onChange={onChange}
          />
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(() => 1)}
            // NOT "Add one X ticket" — that is the stepper's plus button, and
            // two different controls answering to one name is how a screen
            // reader user, or a test, presses the wrong one.
            aria-label={`Add ${tier.name}`}
            className={cn(
              'inline-flex h-11 min-w-24 items-center justify-center rounded-xl border border-border-strong px-5',
              'text-body-sm font-semibold text-foreground transition-colors duration-fast',
              'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
            )}
          >
            Add
          </button>
        )}
      </div>

      {/* Full width, below the name/price/stepper row: a ladder squeezed into
          the left column (beside the stepper) wraps every label to a word a line. */}
      {!disabled ? (
        <div className="flex w-full flex-col">
          <PricingSchedule tier={tier} />
          <GroupLadder tier={tier} quantity={quantity} />
        </div>
      ) : null}
    </div>
  );
}

function Stepper({
  label,
  value,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  disabled: boolean;
  onChange: (next: (current: number) => number) => void;
}) {
  // Each press is expressed as a CHANGE to whatever the quantity is at the
  // moment it lands, never as "the number I last rendered, plus one". The
  // rendered value trails the URL by a render, so two quick taps computed from
  // it would both write the same number and the second would be lost — which is
  // a bug this funnel actually shipped once, on the money path.
  return (
    // The one filled control in the list, and the reason it is filled: a chosen
    // tier has to be identifiable at a glance in a list of rows that otherwise
    // look identical. It is the ink of the CTA, not a brand colour on a state.
    <div className="flex h-12 items-center rounded-xl border border-border bg-background px-0.5 text-success">
      <StepButton
        label={`Remove one ${label} ticket`}
        disabled={disabled || value <= 0}
        onClick={() => onChange((current) => Math.max(current - 1, 0))}
      >
        <Minus className="size-4" aria-hidden />
      </StepButton>
      <output
        aria-label={`${label} quantity`}
        className="min-w-7 text-center text-body font-semibold tabular-nums"
      >
        {value}
      </output>
      <StepButton
        label={`Add one ${label} ticket`}
        disabled={disabled || value >= max}
        onClick={() => onChange((current) => Math.min(current + 1, max))}
      >
        <Plus className="size-4" aria-hidden />
      </StepButton>
    </div>
  );
}

function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex size-11 items-center justify-center rounded-lg transition-colors duration-fast',
        'hover:bg-success/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent',
      )}
    >
      {children}
    </button>
  );
}

/**
 * "Details" opens the description and perks under a tier. They were always
 * printed, which made every row three lines taller whether or not somebody
 * wanted them; one press now reveals them, and a tier with nothing to say draws
 * no toggle at all.
 */
function TierDetails({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  return (
    <div className="pt-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-caption font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Details
        <ChevronUp
          className={cn('size-3.5 transition-transform', !open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open ? (
        <div id={id} className="flex flex-col gap-2 pt-3">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/**
 * One row per pass of a GROUP PASS tier — "Group of 2 · ₹450", "Group of 5 ·
 * ₹1,000". The price is for the whole party, so the row says so rather than
 * quoting the tier's own face price, which is not what anybody pays.
 */
function GroupPassChoices({
  tier,
  disabled,
  quantityOf,
  onChange,
}: {
  tier: TicketTier;
  disabled: boolean;
  quantityOf: (optionId: string) => number;
  onChange: (optionId: string, next: (current: number) => number) => void;
}) {
  return (
    <ul aria-label={`${tier.name} passes`} className="mt-2 flex flex-col gap-2">
      {(tier.group_options ?? []).map((option) => {
        const quantity = quantityOf(option.id);
        const left = Math.max(option.quantity - (option.sold ?? 0) - (option.reserved ?? 0), 0);
        const name = `${tier.name} — group of ${option.people}`;
        return (
          <li
            key={option.id}
            className="flex items-center justify-between gap-3 rounded-2xl border border-border px-3 py-2"
          >
            <span className="flex flex-col">
              <span className="text-body-sm font-semibold text-foreground">
                Group of {option.people}
              </span>
              <span className="text-caption tabular-nums text-muted-foreground">
                {formatFromPrice(option.price_minor)} for the group
                {left > 0 ? '' : ' · sold out'}
              </span>
            </span>
            {quantity > 0 ? (
              <Stepper
                label={name}
                value={quantity}
                max={left}
                disabled={disabled}
                onChange={(update) => onChange(option.id, update)}
              />
            ) : (
              <button
                type="button"
                disabled={disabled || left < 1}
                onClick={() => onChange(option.id, () => 1)}
                aria-label={`Add ${name}`}
                className={cn(
                  'inline-flex h-10 min-w-20 items-center justify-center rounded-xl border border-border-strong px-4',
                  'text-body-sm font-semibold text-foreground transition-colors duration-fast',
                  'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
                )}
              >
                Add
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const GENDER_OPTIONS: ReadonlyArray<{ gender: Gender | undefined; label: string }> = [
  { gender: 'male', label: 'Male' },
  { gender: 'female', label: 'Female' },
  { gender: undefined, label: 'Standard' },
];

/**
 * One tier, priced by who is coming — chosen per person, not per tier.
 *
 * Self-declared and optional: "Standard" is the price for anybody who does not
 * pick, so nobody is forced to state a gender to buy. The prices shown are the
 * estimate; the charge is decided by the server under the tier's lock, and the
 * door sees the gender that was chosen.
 */
function GenderChoices({
  tier,
  disabled,
  max,
  total,
  quantityOf,
  onChange,
}: {
  tier: TicketTier;
  disabled: boolean;
  max: number;
  total: number;
  quantityOf: (gender: Gender | undefined) => number;
  onChange: (gender: Gender | undefined, next: (current: number) => number) => void;
}) {
  return (
    <ul aria-label={`${tier.name} prices by gender`} className="mt-2 flex flex-col gap-2">
      {GENDER_OPTIONS.filter(
        (option) =>
          option.gender === undefined || tier.gender_prices?.[option.gender] !== undefined,
      ).map((option) => {
        const quantity = quantityOf(option.gender);
        const room = Math.max(max - (total - quantity), 0);
        const price = genderUnitPrice(tier, Math.max(quantity, 1), option.gender);
        const name = `${tier.name} — ${option.label}`;
        return (
          <li
            key={option.label}
            className="flex items-center justify-between gap-3 rounded-2xl border border-border px-3 py-2"
          >
            <span className="flex flex-col">
              <span className="text-body-sm font-semibold text-foreground">{option.label}</span>
              <span className="text-caption tabular-nums text-muted-foreground">
                {formatFromPrice(price)}
              </span>
            </span>
            {quantity > 0 ? (
              <Stepper
                label={name}
                value={quantity}
                max={room}
                disabled={disabled}
                onChange={(update) => onChange(option.gender, update)}
              />
            ) : (
              <button
                type="button"
                disabled={disabled || room < 1}
                onClick={() => onChange(option.gender, () => 1)}
                aria-label={`Add ${name}`}
                className={cn(
                  'inline-flex h-10 min-w-20 items-center justify-center rounded-xl border border-border-strong px-4',
                  'text-body-sm font-semibold text-foreground transition-colors duration-fast',
                  'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
                )}
              >
                Add
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The tier's price ladder, one rung under another: each sale phase (early bird
 * …) and then the regular price, the live one marked "Current". Absent for a tier
 * with no discounted phase. Stacked rather than side by side so the whole
 * schedule is readable at once on a phone, with no sideways scroll.
 */
export function PricingSchedule({ tier }: { tier: TicketTier }) {
  // `now` starts null so the server and first client render agree; an ended
  // phase is dropped on the first tick after mount.
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => setNow(Date.now()), []);
  const rows = pricingSchedule(tier, formatPresale, now);
  if (rows.length === 0) return null;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <p className="text-caption font-semibold text-foreground">Pricing schedule</p>
      <p className="-mt-1 text-caption text-muted-foreground">Book early to get the best price.</p>
      <ul aria-label={`${tier.name} pricing schedule`} className="flex flex-col gap-2">
        {rows.map((row) => (
          <li
            key={row.key}
            aria-current={row.state === 'current' ? 'true' : undefined}
            className={cn(
              'flex items-center justify-between gap-3 rounded-2xl border px-3 py-2',
              row.state === 'current'
                ? 'border-success/40 bg-success-subtle'
                : 'border-border bg-surface',
            )}
          >
            <span className="flex min-w-0 flex-col">
              <span
                className={cn(
                  'text-body-sm font-semibold',
                  row.state === 'current' ? 'text-success-subtle-foreground' : 'text-foreground',
                )}
              >
                {row.label}
              </span>
              {row.note ? (
                <span className="text-caption text-muted-foreground">{row.note}</span>
              ) : null}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {row.state === 'current' ? (
                <span className="rounded-full bg-success px-2 py-0.5 text-caption font-semibold text-success-foreground">
                  Current
                </span>
              ) : null}
              <span className="text-body-sm font-semibold tabular-nums text-foreground">
                {formatFromPrice(row.price)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The group prices of a tier, one under another: "Group of 4", "Group of 6" …
 * each with the per-ticket price and the order sizes it covers. A custom number
 * of tickets is simply an order size between two groups, and it pays the nearest
 * SMALLER group's price (5 tickets pay the group-of-4 price, 7 the group-of-6
 * price), which is exactly what `groupBandAt` — and the server — decide. The
 * row for the price the current quantity pays is marked "Current". Absent for a
 * tier with no group prices.
 */
export function GroupLadder({ tier, quantity }: { tier: TicketTier; quantity: number }) {
  // A group price is only worth listing if it beats what a single ticket costs
  // right now (a live early-bird can already be cheaper than a group price), and
  // it is only "Current" when it is the price actually charged.
  const single = unitPriceFor(tier);
  const bands = eligibleBands(tier).filter((band) => band.price_minor < single);
  if (bands.length === 0) return null;
  const reached = groupBandAt(tier, quantity);
  const current = reached && reached.price_minor < single ? reached : null;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <p className="text-caption font-semibold text-foreground">Group pricing</p>
      <p className="-mt-1 text-caption text-muted-foreground">
        Any other number of tickets gets the nearest smaller group&apos;s price per ticket.
      </p>
      <ul aria-label={`${tier.name} group pricing`} className="flex flex-col gap-2">
        {bands.map((band, index) => {
          const next = bands[index + 1];
          const covers = next
            ? next.min_quantity - band.min_quantity === 1
              ? `${band.min_quantity} tickets`
              : `${band.min_quantity}–${next.min_quantity - 1} tickets`
            : `${band.min_quantity} or more tickets`;
          const isCurrent = current?.min_quantity === band.min_quantity;
          return (
            <li
              key={band.min_quantity}
              aria-current={isCurrent ? 'true' : undefined}
              className={cn(
                'flex items-center justify-between gap-3 rounded-2xl border px-3 py-2',
                isCurrent ? 'border-success/40 bg-success-subtle' : 'border-border bg-surface',
              )}
            >
              <span className="flex min-w-0 flex-col">
                <span
                  className={cn(
                    'text-body-sm font-semibold',
                    isCurrent ? 'text-success-subtle-foreground' : 'text-foreground',
                  )}
                >
                  Group of {band.min_quantity}
                </span>
                <span className="text-caption text-muted-foreground">{covers}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {isCurrent ? (
                  <span className="rounded-full bg-success px-2 py-0.5 text-caption font-semibold text-success-foreground">
                    Current
                  </span>
                ) : null}
                <span className="text-body-sm font-semibold tabular-nums text-foreground">
                  {formatFromPrice(band.price_minor)}
                  <span className="text-caption font-normal text-muted-foreground"> / ticket</span>
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function formatPresale(iso: string | null | undefined): string {
  if (!iso) return 'soon';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}
