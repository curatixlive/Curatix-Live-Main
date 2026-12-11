'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchEventContent } from '@/lib/api/event-content';
import { fetchEventCrew } from '@/lib/api/crew';
import { useLastEventSuggestions } from '@/lib/organizer/last-event';
import { CalendarDays, ExternalLink, MapPin } from 'lucide-react';
import {
  DESCRIPTION_SOFT_MAX,
  clampDescription,
  CITY_MAX,
  TITLE_MAX,
  VENUE_MAX,
  isDraftUntouched,
  type Draft,
  type Issue,
} from '@/lib/organizer/wizard/model';
import { CityCombobox } from '@/components/ui/city-combobox';
import { parseMapsLink } from '@/lib/maps/parse-maps-link';
import { directionsUrl, reverseGeocode } from '@/lib/api/maps';
import { Button, Input } from '@/components/ui';
import { PinPicker } from '@/components/maps/pin-picker';
import { VenueAutocomplete, type VenueSelection } from '@/components/maps/venue-autocomplete';
import {
  FieldFrame,
  FieldGroup,
  AccordionCard,
  Section,
  SelectField,
  StepHeader,
  TextArea,
  TextField,
  fieldMessageId,
  type DraftSave,
} from './fields';
import { CATEGORIES } from '@/lib/discovery/categories';
import { cityByName } from '@/lib/discovery/cities';
import { SchedulePanel } from './schedule-panel';
import { CrewPicker } from './crew-picker';
import { StartFromEvent } from './start-from-event';
import { RunningOrder } from './running-order';

type StepProps = {
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  issues: Issue[];
  /** The save engine's health, for a NeedsSavedDraft panel's honest closing
   *  line. Only the steps that render one receive it. */
  save?: DraftSave;
};

const errorFor = (issues: Issue[], field: string) =>
  issues.find((issue) => issue.field === field)?.message;

/* ─────────────────────────────── basics ─────────────────────────────── */

/**
 * There is no organisation picker. The event is created under the organisation
 * the dashboard is currently scoped to (the header's selection), which the
 * wizard hook adopts — see `activeOrganizationId` in `event-wizard.tsx`.
 */
export function BasicsStep({ draft, update, issues }: StepProps) {
  const last = useLastEventSuggestions();
  return (
    <div className="flex flex-col gap-block">
      <StepHeader title="Basics" step={1} />

      {/* The offer to copy, made where the retyping is about to happen — and
          only while there is nothing to lose. `isDraftUntouched` is false the
          moment a title is typed or the draft reaches the server, so this can
          never sit above work in progress inviting somebody to discard it. */}
      {isDraftUntouched(draft) ? <StartFromEvent /> : null}

      {/* ── EVERY FIELD BEHIND ITS OWN HEADING ──────────────────────────
          At the owner's instruction: nothing on this step is editable until
          its card is opened. The mitigation that makes it workable is the
          `count` — a collapsed card shows the value it holds, so the step
          still reads as a summary of the event rather than a row of closed
          doors with no way to tell which are filled.

          `autoFocus` is gone with the wrapper. A field inside a closed
          `<details>` cannot take focus, and asking for it would either fight
          the collapse or silently do nothing. */}
      <AccordionCard
        title="Event title"
        count={shortTitle(draft.title)}
        invalid={Boolean(errorFor(issues, 'title'))}
      >
        <TextField
          id="event-title"
          label="Event title"
          hideLabel
          value={draft.title}
          onChange={(title) => update({ title })}
          suggestion={last.title}
          max={TITLE_MAX}
          error={errorFor(issues, 'title')}
        />
      </AccordionCard>

      {/* `softMax` and not `max`, and the difference matters here more than
          anywhere else on the form: the server's `description` field has no
          `max_length`, and this number came DOWN from 2000, so drafts already
          exist between the two. Enforcing it would block or truncate a
          description the API accepts and the organiser can see on screen. It
          warns; `overHint` is what it says. */}
      <AccordionCard
        title="Description"
        count={draft.description.trim() ? `${draft.description.trim().length}` : undefined}
      >
        <TextArea
          id="event-description"
          label="Description"
          hideLabel
          value={draft.description}
          onChange={(description) => update({ description: clampDescription(description) })}
          suggestion={last.description}
          softMax={DESCRIPTION_SOFT_MAX}
          hint={`Up to ${DESCRIPTION_SOFT_MAX} characters. Anything longer is trimmed automatically.`}
        />
      </AccordionCard>

      <Section title="Category">
        <CategoryPicker
          value={draft.category}
          onChange={(category) =>
            update({ category, customCategoryId: '', customCategoryLabel: '' })
          }
        />
      </Section>
    </div>
  );
}

/* ──────────────────────────────── venue ─────────────────────────────── */

/**
 * "Use my current location" — for an organiser standing at the venue.
 *
 * The browser asks for permission only when this is PRESSED, never on load, and
 * a refusal is reported in words: the form is complete without it. The position
 * is written as a hand-placed pin (`placeId` cleared — a non-empty place id
 * means the coordinates are Google's for that place), and the address, city and
 * postcode are filled from a reverse geocode only where the field is still
 * empty, so it never overwrites what somebody typed. If the geocoder is not
 * configured the pin is still saved and the address is left for them.
 */
function UseCurrentLocation({ draft, update }: Pick<StepProps, 'draft' | 'update'>) {
  const [state, setState] = React.useState<'idle' | 'locating' | 'denied' | 'failed' | 'done'>(
    'idle',
  );

  const locate = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState('failed');
      return;
    }
    setState('locating');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        update({ latitude, longitude, placeId: '' });
        void reverseGeocode(latitude, longitude)
          .then((found) =>
            update({
              address: draft.address || found.formatted_address.slice(0, 255),
              city: draft.city || found.city,
              postalCode: draft.postalCode || (found.postal_code ?? '').slice(0, 12),
            }),
          )
          .catch(() => undefined)
          .finally(() => setState('done'));
      },
      (error) => setState(error.code === error.PERMISSION_DENIED ? 'denied' : 'failed'),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={locate}
        disabled={state === 'locating'}
        className="w-fit"
      >
        <MapPin className="size-3.5" aria-hidden />
        {state === 'locating' ? 'Finding you…' : 'Use my current location'}
      </Button>
      <p className="text-caption text-muted-foreground" role="status">
        {state === 'denied'
          ? 'Location is switched off for this site. Search for the venue instead.'
          : state === 'failed'
            ? 'Could not get your position. Search for the venue instead.'
            : state === 'done'
              ? 'Pin set from your position. Check the address below.'
              : 'Optional. Your browser will ask before sharing your position.'}
      </p>
    </div>
  );
}

/**
 * Where it happens — a search, a city, and a pin.
 *
 * ── THE VENUE IS A PLACE PICKER, AND STILL A TEXT FIELD ───────────────────
 *
 * `VenueAutocomplete` writes `venue`, `city`, `placeId` and both coordinates in
 * one go when a Google suggestion is picked, and behaves as a plain text input
 * when it is not — a farm, a new space or a private address must still be
 * listable. It degrades itself: with no server Maps key it says so and takes
 * typing only, so this step never has a dead search box in it.
 *
 * ── WHEN THE PIN SURVIVES AN EDIT TO THE NAME ─────────────────────────────
 *
 * Typing over a PICKED place clears its coordinates, because a name that no
 * longer matches the pinned place would leave the map on another building. A pin
 * the organizer DROPPED BY HAND is different — they chose it for this venue, and
 * fixing a typo in the name is not a reason to throw it away. So only the
 * picker's own pin is cleared by typing; a hand-placed one is cleared by the pin
 * control, which is the thing that placed it.
 *
 * That is also the invariant `Draft.placeId` documents: a non-empty place id
 * means the coordinates are GOOGLE'S for that place, so a hand-dropped pin
 * always clears it.
 */
export function VenueStep({ draft, update, issues }: StepProps) {
  const mapsQuery = [draft.venue, draft.city].filter(Boolean).join(', ');
  const venueError = errorFor(issues, 'venue');
  const cityError = errorFor(issues, 'city');
  /** The saved pin, as the shared `directionsUrl` wants it. Narrowed once here
   *  rather than asserted at the call site — the pair is either whole or absent. */
  const pin =
    draft.latitude !== null && draft.longitude !== null
      ? { latitude: draft.latitude, longitude: draft.longitude }
      : null;

  const autoFilledRef = React.useRef({
    address: '',
    state: '',
    postalCode: '',
  });
  const handleCityChange = (nextCityRaw: string) => {
    const nextCity = nextCityRaw.slice(0, CITY_MAX);
    const cityChanged = nextCity.trim().toLowerCase() !== draft.city.trim().toLowerCase();
    if (
      cityChanged &&
      (draft.venue ||
        draft.placeId ||
        draft.address ||
        draft.state ||
        draft.postalCode ||
        draft.latitude !== null ||
        draft.longitude !== null)
    ) {
      const cityState = (cityByName(nextCity)?.state ?? '').slice(0, 120);
      autoFilledRef.current = { address: '', state: cityState, postalCode: '' };
      update({
        city: nextCity,
        venue: '',
        placeId: '',
        address: '',
        state: cityState,
        postalCode: '',
        latitude: null,
        longitude: null,
      });
      return;
    }
    // Choosing a city fills its state, unless somebody has typed their own.
    const cityState = (cityByName(nextCity)?.state ?? '').slice(0, 120);
    if (cityState && (!draft.state.trim() || draft.state === autoFilledRef.current.state)) {
      autoFilledRef.current.state = cityState;
      update({ city: nextCity, state: cityState });
      return;
    }
    update({ city: nextCity });
  };

  const pickVenue = (selection: VenueSelection) => {
    const handPlaced = draft.placeId === '' && draft.latitude !== null && draft.longitude !== null;
    // A cleared selection (typing, or the field's own clear button) never
    // carries coordinates; a picked place always does. So "keep what we have"
    // is exactly "this selection dropped a pin AND the pin was ours to keep".
    const keepPin = handPlaced && selection.place_id === '' && selection.latitude === null;
    const patch: Partial<Draft> = {
      venue: selection.venue.slice(0, VENUE_MAX),
      // Keep selected city unless the picked place supplies a resolved city when blank.
      city: selection.city || draft.city,
      placeId: selection.place_id,
      latitude: keepPin ? draft.latitude : selection.latitude,
      longitude: keepPin ? draft.longitude : selection.longitude,
    };
    if (selection.place_id) {
      const nextAddress = (selection.address ?? '').slice(0, 255);
      // The curated city's state is a known fact; Google's address is parsed
      // from free text, so it is only the fallback.
      const nextState = (
        (cityByName(selection.city || draft.city)?.state ?? '') ||
        selection.state ||
        ''
      ).slice(0, 120);
      const nextPostal = (selection.postal_code ?? '').slice(0, 12);
      if (
        nextAddress &&
        (!draft.address.trim() || draft.address === autoFilledRef.current.address)
      ) {
        patch.address = nextAddress;
        autoFilledRef.current.address = nextAddress;
      }
      if (nextState && (!draft.state.trim() || draft.state === autoFilledRef.current.state)) {
        patch.state = nextState;
        autoFilledRef.current.state = nextState;
      }
      if (
        nextPostal &&
        (!draft.postalCode.trim() || draft.postalCode === autoFilledRef.current.postalCode)
      ) {
        patch.postalCode = nextPostal;
        autoFilledRef.current.postalCode = nextPostal;
      }
    }
    update(patch);
  };

  return (
    <div className="flex flex-col gap-block">
      <StepHeader title="Venue" step={2} />

      <Section title="Location">
        <FieldFrame id="event-city" label="City" error={cityError}>
          <CityCombobox
            id="event-city"
            value={draft.city}
            onChange={handleCityChange}
            invalid={Boolean(cityError)}
            describedBy={fieldMessageId('event-city', cityError)}
          />
        </FieldFrame>

        <FieldFrame
          id="event-venue"
          label="Venue"
          count={{ used: draft.venue.length, max: VENUE_MAX }}
          error={venueError}
        >
          <VenueAutocomplete
            id="event-venue"
            value={draft.venue}
            placeId={draft.placeId}
            city={draft.city}
            disabled={!draft.city.trim()}
            onChange={pickVenue}
            describedBy={fieldMessageId('event-venue', venueError)}
            invalid={Boolean(venueError)}
          />
        </FieldFrame>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="event-address" className="text-body-sm font-medium">
            Address &amp; area / locality{' '}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Input
            id="event-address"
            value={draft.address}
            onChange={(event) => update({ address: event.target.value.slice(0, 255) })}
            placeholder="Street, area / locality, landmark"
            autoComplete="street-address"
          />
        </div>

        <div className="grid gap-stack sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="event-state" className="text-body-sm font-medium">
              State <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input
              id="event-state"
              value={draft.state}
              onChange={(event) => update({ state: event.target.value.slice(0, 120) })}
              autoComplete="address-level1"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="event-postal" className="text-body-sm font-medium">
              ZIP / postal code{' '}
              <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input
              id="event-postal"
              value={draft.postalCode}
              onChange={(event) => update({ postalCode: event.target.value.slice(0, 12) })}
              autoComplete="postal-code"
              inputMode="text"
            />
          </div>
        </div>

        {pin ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="event-map-link" className="text-body-sm font-medium">
              Map link{' '}
              <span className="font-normal text-muted-foreground">(filled in automatically)</span>
            </label>
            <Input
              id="event-map-link"
              readOnly
              value={directionsUrl(draft.venue, draft.city, pin)}
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
        ) : null}

        <UseCurrentLocation draft={draft} update={update} />
      </Section>

      {/* ── ONE LOCATION, TWO WAYS TO GIVE IT ──────────────────────────
          A pin and a pasted link are INPUT METHODS for the same pair of
          columns (`latitude`/`longitude`), which is what makes the choice
          genuinely exclusive rather than two half-answers to reconcile: the
          event page, the directions link and the JSON-LD all read those two
          numbers and there is nowhere for a second answer to live. */}
      <LocationMethod draft={draft} update={update} />

      {/* The outbound link stays, next to a map rather than instead of one. It
          answers a different question — it opens in the organizer's own Maps,
          with street view and the surrounding roads — and it is the ONLY check
          available where the browser key is absent and the pin map above
          rendered nothing.

          `directionsUrl` rather than a hand-built query: once there is a pin it
          links the COORDINATES, so the link opens the exact spot being saved
          rather than a search for a name Google may resolve elsewhere. */}
      {mapsQuery ? (
        <Button
          variant="outline"
          size="sm"
          asChild
          className="w-fit max-w-full justify-start overflow-hidden"
        >
          <a
            href={directionsUrl(draft.venue, draft.city, pin)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">
              {pin ? 'Open the pin in Maps' : `Open “${mapsQuery}” in Maps`}
            </span>
            <ExternalLink className="size-3.5 shrink-0" aria-hidden />
          </a>
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The browse category.
 *
 * ── TILES, NOT A SELECT ───────────────────────────────────────────────────
 *
 * Eight options, each of which already has a drawn scene the visitor will see
 * on the browse page. Showing the organiser the SAME picture their event will
 * sit under is what makes the choice concrete — a dropdown reading "Nightlife"
 * is a word, and the tile is where the event actually ends up.
 *
 * ── "NONE OF THESE" IS AN OPTION, AND IT IS NOT A NINTH CATEGORY ──────────
 *
 * Blank means uncategorised, which is a real state rather than an omission: an
 * event that is genuinely none of the eight should not be filed under the
 * least-wrong one, because browse would then show it to people who asked for
 * something else. It sits apart from the grid for that reason.
 */
const CATEGORY_CLEAR = '__clear__';

function CategoryPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <SelectField
      id="event-category"
      label="Category"
      placeholder="Select a category"
      value={value}
      onChange={(next) => {
        if (next === CATEGORY_CLEAR) {
          onChange('');
          return;
        }
        onChange(next);
      }}
      options={[
        ...(value ? [{ value: CATEGORY_CLEAR, label: 'Not decided yet' }] : []),
        ...CATEGORIES.map((category) => ({ value: category.slug, label: category.label })),
      ]}
    />
  );
}

/**
 * Pin on a map, or paste a Google Maps link. One at a time.
 *
 * ── WHY EXCLUSIVE IS HONEST HERE AND NOT MERELY TIDY ─────────────────────
 *
 * Both write `latitude` and `longitude`. There is no third column for "the
 * link they pasted", deliberately — storing the URL as well would be a second
 * source of truth for where the event is, and the two would disagree the first
 * time somebody moved the pin. So the toggle is not a preference, it is which
 * control is currently allowed to write the pair.
 *
 * Switching method does NOT clear the coordinates. Somebody who pins, then
 * pastes a link to check it, then switches back should not find their pin
 * gone — the pair is the answer, and neither control owns it.
 */
function LocationMethod({
  draft,
  update,
}: {
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
}) {
  const [method, setMethod] = React.useState<'pin' | 'link'>('pin');
  const [link, setLink] = React.useState('');
  const [linkError, setLinkError] = React.useState<string | null>(null);

  const pinned = draft.latitude !== null && draft.longitude !== null;

  const applyLink = (raw: string) => {
    setLink(raw);
    if (!raw.trim()) {
      setLinkError(null);
      return;
    }
    const parsed = parseMapsLink(raw);
    if (!parsed) {
      // NAMED, because the commonest paste is the short share link and the
      // fix is one press in Google Maps. "Invalid link" would send nobody
      // anywhere.
      setLinkError(
        'That link has no coordinates in it. Open it in Google Maps and copy the full address-bar link, or paste the latitude and longitude.',
      );
      return;
    }
    setLinkError(null);
    // A pasted place is nobody's place id — the same invariant a hand-placed
    // pin follows.
    update({ latitude: parsed.latitude, longitude: parsed.longitude, placeId: '' });
  };

  return (
    <Section title="Exact location" count={pinned ? 'Set' : undefined}>
      <div className="flex flex-col gap-stack">
        <SelectField
          id="event-location-method"
          label="How to give the exact location"
          value={method}
          onChange={(next) => setMethod(next as 'pin' | 'link')}
          options={[
            { value: 'pin', label: 'Pin the exact spot on the map' },
            { value: 'link', label: 'Paste a Google Maps link' },
          ]}
        />

        {method === 'pin' ? (
          <PinPicker
            venue={draft.venue}
            city={draft.city}
            latitude={draft.latitude}
            longitude={draft.longitude}
            onPick={(pin) =>
              update({
                latitude: pin.latitude,
                longitude: pin.longitude,
                placeId: '',
                city: draft.city.trim() ? draft.city : pin.city.slice(0, CITY_MAX),
              })
            }
            onClear={() => update({ placeId: '', latitude: null, longitude: null })}
          />
        ) : (
          <div className="flex flex-col gap-1.5">
            <TextField
              id="event-maps-link"
              label="Google Maps link"
              value={link}
              onChange={applyLink}
              error={linkError ?? undefined}
            />
            {pinned && !linkError ? (
              <p className="text-caption text-success-subtle-foreground">
                Location set from the link.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </Section>
  );
}

/* ─────────────────────────────── schedule ───────────────────────────── */

// `save` is no longer destructured: the three sections below used to hand it
// to a `NeedsSavedDraft` panel so the wall could offer a Save button. With the
// wall gone there is nothing on this step that saves on demand — the wizard's
// own autosave and the action bar own that.
export function ScheduleStep({ draft, update, issues }: StepProps) {
  // Same query keys the two panels use, so these share their cache: the
  // switches read ON whenever the event already has an order or a lineup.
  const savedOrder = useQuery({
    queryKey: ['event-content', draft.eventId || null],
    queryFn: () => fetchEventContent(draft.eventId as string),
    enabled: Boolean(draft.eventId),
  });
  const savedCrew = useQuery({
    queryKey: ['organizer', 'event-crew', draft.eventId || null],
    queryFn: () => fetchEventCrew(draft.eventId as string),
    staleTime: 30_000,
    enabled: Boolean(draft.eventId),
  });
  const orderActive =
    draft.pendingTimeline.length > 0 || (savedOrder.data?.timeline?.length ?? 0) > 0;
  const crewActive = draft.crewIds.length > 0 || (savedCrew.data?.length ?? 0) > 0;
  return (
    <div className="flex flex-col gap-block">
      <StepHeader title="Schedule" step={3} />

      <FieldGroup title="When is your event happening?" icon={<CalendarDays className="size-4" />}>
        <SchedulePanel draft={draft} update={update} issues={issues} />
      </FieldGroup>

      <Section toggle active={orderActive} title="Running order">
        <RunningOrder
          organizationId={draft.organizationId}
          eventId={draft.eventId || null}
          startsAtLocal={draft.startsAt}
          pending={draft.pendingTimeline}
          onPending={(pendingTimeline) => update({ pendingTimeline })}
        />
      </Section>

      <Section toggle active={crewActive} title="Who's taking the stage">
        <CrewPicker
          eventId={draft.eventId || null}
          staged={draft.crewIds}
          onStaged={(crewIds) => update({ crewIds })}
        />
      </Section>
    </div>
  );
}

/** The accordion summary for the title: clipped with an ellipsis, never mid-word silently. */
function shortTitle(title: string): string {
  const text = title.trim();
  if (!text) return 'Required';
  return text.length > 28 ? `${text.slice(0, 27).trimEnd()}…` : text;
}
