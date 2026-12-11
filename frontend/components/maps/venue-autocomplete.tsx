'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Loader2, MapPin, Search, X } from 'lucide-react';
import {
  fetchMapsConfig,
  fetchPlaceDetail,
  fetchVenueSuggestions,
  type PlaceSuggestion,
} from '@/lib/api/maps';
import { cn } from '@/lib/utils/cn';

/**
 * The organizer's venue picker.
 *
 * ── WHAT IT WRITES, AND WHY ALL FOUR TOGETHER ─────────────────────────────
 *
 * Picking a suggestion sets `venue`, `city`, `place_id`, `latitude` and
 * `longitude` in one go. The last three are what make the event page's map
 * real: without them the page falls back to an address and a directions
 * link, which is honest but plainer.
 *
 * ── TYPING FREEHAND IS STILL ALLOWED ──────────────────────────────────────
 *
 * A venue that Google has never heard of — a farm, a new space, a private
 * address — must still be listable. So this is an input with suggestions,
 * not a select: typing writes `venue` and clears the coordinates, because a
 * name that no longer matches the pinned place must not keep that pin.
 *
 * ── THE SESSION TOKEN IS A BILLING CONTROL ────────────────────────────────
 *
 * Google bills autocomplete per SESSION when one token groups the keystrokes
 * with the final Place Details call, and per REQUEST when it does not. One
 * token is minted per picking session and discarded after the Details call,
 * which is the difference between one billed session and one bill per
 * keypress.
 */

export type VenueSelection = {
  venue: string;
  city: string;
  address?: string;
  state?: string;
  postal_code?: string;
  place_id: string;
  latitude: number | null;
  longitude: number | null;
};

/** Extract state from Google formatted_address when available (e.g. "..., Bengaluru, Karnataka 560001, India"). */
function extractStateFromAddress(
  formattedAddress: string,
  city: string,
  postalCode: string,
): string {
  if (!formattedAddress) return '';
  const parts = formattedAddress
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return '';
  const withoutCountry =
    parts[parts.length - 1]?.toLowerCase() === 'india' ? parts.slice(0, -1) : parts;
  const cityLower = city.trim().toLowerCase();
  for (let i = withoutCountry.length - 1; i >= 0; i -= 1) {
    let segment = withoutCountry[i];
    if (postalCode) {
      segment = segment.replace(postalCode, '').trim();
    }
    segment = segment.replace(/\b\d{5,6}\b/g, '').trim();
    if (!segment) continue;
    if (cityLower && segment.toLowerCase() === cityLower) continue;
    return segment;
  }
  return '';
}

type Props = {
  value: string;
  /** The place id already saved for this venue, if any. Without it, reopening a
   *  draft or an existing event said "Not pinned" about a venue that WAS pinned:
   *  the pinned state lived only in this component and reset on every mount. */
  placeId?: string;
  city?: string;
  onChange: (selection: VenueSelection) => void;
  /** ISO 3166-1 alpha-2, lowercase. Biases suggestions to one country. */
  country?: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /**
   * The form's own error line for this field, so a validation message near the
   * input is actually announced. The Studio's fields all wire `aria-describedby`
   * + `aria-invalid` rather than just printing a `<p>` nearby (see
   * `components/organizer/wizard/fields.tsx`), and this control has to be able
   * to do the same or it would be the one field a screen reader skips.
   */
  describedBy?: string;
  invalid?: boolean;
};

/** A UUID for Google's session token. `crypto.randomUUID` where available. */
function newSessionToken(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function VenueAutocomplete({
  value,
  placeId = '',
  city = '',
  onChange,
  country = 'in',
  id = 'venue',
  placeholder = 'Search for a venue, or type your own',
  disabled,
  className,
  describedBy,
  invalid,
}: Props) {
  const [query, setQuery] = React.useState(value);
  const [open, setOpen] = React.useState(false);
  const [pinned, setPinned] = React.useState(Boolean(placeId));
  const [resolving, setResolving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const sessionToken = React.useRef(newSessionToken());
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => setQuery(value), [value]);
  React.useEffect(() => setPinned(Boolean(placeId)), [placeId]);

  const config = useQuery({
    queryKey: ['maps', 'config'],
    queryFn: fetchMapsConfig,
    staleTime: 600_000,
    retry: 1,
  });
  const mapsAvailable = config.data?.available === true;

  // Debounced. Autocomplete is billed per keystroke without a session token
  // and this is a paid API either way — 250ms is below the threshold where
  // typing feels laggy and well above one request per character.
  const [debounced, setDebounced] = React.useState(query);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const cityTrimmed = city.trim();
  const isDisabled = Boolean(disabled) || !cityTrimmed;

  const suggestions = useQuery({
    queryKey: ['maps', 'autocomplete', debounced, cityTrimmed, country],
    queryFn: () =>
      fetchVenueSuggestions({
        q: debounced,
        city: cityTrimmed,
        session_token: sessionToken.current,
        country,
      }),
    // Below two characters Google returns noise and still bills for it.
    enabled: mapsAvailable && open && !isDisabled && debounced.trim().length >= 2,
    staleTime: 60_000,
  });

  React.useEffect(() => {
    const onClickAway = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClickAway);
    return () => document.removeEventListener('mousedown', onClickAway);
  }, []);

  const handleType = (next: string) => {
    setQuery(next);
    setOpen(true);
    setError(null);
    if (pinned) {
      // The name no longer matches the pinned place, so the pin is now a lie
      // about a different building. Cleared rather than kept.
      setPinned(false);
      onChange({ venue: next, city, place_id: '', latitude: null, longitude: null });
    } else {
      onChange({ venue: next, city, place_id: '', latitude: null, longitude: null });
    }
  };

  const pick = async (suggestion: PlaceSuggestion) => {
    setOpen(false);
    setResolving(true);
    setError(null);
    try {
      const place = await fetchPlaceDetail(suggestion.place_id, sessionToken.current);
      const resolvedCity = place.city || city;
      const derivedState = extractStateFromAddress(
        place.formatted_address,
        resolvedCity,
        place.postal_code,
      );
      setQuery(place.name || suggestion.main_text);
      setPinned(true);
      onChange({
        venue: place.name || suggestion.main_text,
        city: resolvedCity,
        address: place.formatted_address || suggestion.secondary_text || '',
        state: derivedState,
        postal_code: place.postal_code || '',
        place_id: place.place_id,
        latitude: place.latitude,
        longitude: place.longitude,
      });
    } catch {
      // Named, not swallowed. The organizer can still type the venue by hand;
      // they just do not get the pin.
      setError('Could not load that place. You can still type the venue yourself.');
      setQuery(suggestion.main_text);
      onChange({
        venue: suggestion.main_text,
        city,
        place_id: '',
        latitude: null,
        longitude: null,
      });
    } finally {
      setResolving(false);
      // A new session for the next pick — the old token is spent.
      sessionToken.current = newSessionToken();
    }
  };

  const rawRows = React.useMemo(() => suggestions.data?.data ?? [], [suggestions.data?.data]);
  const rows = React.useMemo(() => {
    if (!cityTrimmed) return [];
    const target = cityTrimmed.toLowerCase();
    const matched = rawRows.filter(
      (s) =>
        s.description.toLowerCase().includes(target) ||
        s.secondary_text.toLowerCase().includes(target),
    );
    return matched.length > 0 ? matched : rawRows;
  }, [rawRows, cityTrimmed]);
  // The map service can take a few seconds to answer. A spinner in the field and a
  // line under it say it is working — without them the box looks dead and people
  // retype or give up.
  const searching = open && suggestions.isFetching && rows.length === 0;

  return (
    <div ref={containerRef} className={cn('relative flex flex-col gap-1.5', className)}>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" aria-hidden>
          {resolving || searching ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : pinned ? (
            <Check className="size-4 text-success-subtle-foreground" />
          ) : (
            <Search className="size-4 text-muted-foreground" />
          )}
        </span>
        <input
          id={id}
          value={query}
          onChange={(event) => handleType(event.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            // The combobox pattern: Escape dismisses the list, and the list
            // can be summoned back from the keyboard. Without it the open list
            // sat over the fields below it until somebody reached for a mouse.
            if (event.key === 'Escape' && open) {
              event.stopPropagation();
              setOpen(false);
            } else if (event.key === 'ArrowDown' && !open) {
              setOpen(true);
            }
          }}
          placeholder={cityTrimmed ? placeholder : 'Select a city first to search venues'}
          disabled={isDisabled}
          autoComplete="off"
          role="combobox"
          aria-expanded={open && rows.length > 0}
          aria-autocomplete="list"
          aria-controls={`${id}-suggestions`}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          // The same `aria-[invalid=true]` selector the shared `Input` uses, so
          // marking the field invalid and colouring its border are one act.
          className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-9 text-body-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear venue"
            onClick={() => {
              setQuery('');
              setPinned(false);
              onChange({ venue: '', city, place_id: '', latitude: null, longitude: null });
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>

      {searching ? (
        <p
          role="status"
          className="absolute top-full z-20 mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-caption text-muted-foreground shadow-lg"
        >
          Searching places…
        </p>
      ) : null}

      {open && rows.length > 0 ? (
        <ul
          id={`${id}-suggestions`}
          role="listbox"
          className="absolute top-full z-20 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-border bg-surface p-1 shadow-lg"
        >
          {rows.map((suggestion) => (
            <li key={suggestion.place_id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => void pick(suggestion)}
                className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-body-sm font-medium">
                    {suggestion.main_text}
                  </span>
                  <span className="block truncate text-caption text-muted-foreground">
                    {suggestion.secondary_text}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {/* States that change what the organizer should expect, each said once.
          ── TWO CAUSES, TWO MESSAGES ────────────────────────────────────────
          `available === true` was false in two unrelated situations and said
          the same sentence for both: the endpoint answering `available: false`
          because this deployment holds no server key, and the request never
          arriving at all. The first is permanent and the organizer should just
          type the address; the second is a blip worth retrying, and telling
          somebody a working feature is "unavailable" trains them to stop
          trying it. `config.isError` separates them. */}
      {!cityTrimmed ? (
        <p className="text-caption text-muted-foreground">
          Select a city above to enable venue search.
        </p>
      ) : config.isError ? (
        <p className="text-caption text-muted-foreground">
          Could not reach venue search.{' '}
          <button
            type="button"
            onClick={() => void config.refetch()}
            className="underline underline-offset-2 hover:text-foreground"
          >
            Try again
          </button>
          , or type the venue and city.
        </p>
      ) : /* ── A REFUSED SEARCH IS NOT AN EMPTY ONE ──────────────────────
            `suggestions.isError` was never read. `rows` falls back to `[]` on
            failure, so a provider that REFUSES the request rendered exactly
            like a query with no matches: an empty dropdown and no explanation.

            That is the realistic failure here, not a hypothetical one. The
            adapter calls Google's LEGACY Places endpoint
            (`maps.googleapis.com/maps/api/place/...`), which Google does not
            enable on projects created after early 2025 — such a key returns
            `REQUEST_DENIED` on every keystroke while `/maps/config` still
            answers `available: true`, because the key IS configured. Silent
            emptiness would send somebody hunting through their key settings
            for a fault that is in the API VERSION. */
      suggestions.isError && debounced.trim().length >= 2 ? (
        <p role="alert" className="text-caption text-muted-foreground">
          Venue search was refused by the maps provider. Type the venue and city instead —
          everything else on this step works.
        </p>
      ) : !mapsAvailable && !config.isPending ? (
        <p className="text-caption text-muted-foreground">
          Venue search is off for this site. Type the venue name and city.
        </p>
      ) : pinned ? (
        <p className="text-caption text-success-subtle-foreground">
          Pinned. The event page will show a map with this location.
        </p>
      ) : query.trim() ? (
        <p className="text-caption text-muted-foreground">
          Not pinned to a place, so the event page will show the address without a map. Pick a
          suggestion to add one.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-caption text-muted-foreground">
          {error}
        </p>
      ) : null}
    </div>
  );
}
