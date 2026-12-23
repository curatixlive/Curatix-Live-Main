/**
 * Organiser profile refs: `/organiser/{slug}-{uuid}`.
 *
 * The UUID is the identity; the slug is decoration — exactly the scheme events
 * use (`lib/events/ref.ts`). Slugs are NEVER assumed unique, and an old slug
 * keeps resolving after a rename because the uuid is unchanged.
 *
 * Parsing is a fixed-width tail, not a split: the LAST 36 characters must be a
 * uuid, and anything in front of them must end in the `-` we emit. A name full
 * of hyphens, a unicode name that slugged to "" and a bare uuid all parse.
 *
 * Pure (no React, no `next/*`) so it runs anywhere, and the slug is NEVER
 * derived here — the backend computes it once and sends it.
 */

const UUID_LENGTH = 36;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OrganiserRefSource = { id: string; slug?: string | null };

/** The organisation id inside an `/organiser/[ref]` segment, or null (=> 404). */
export function parseOrganiserRef(ref: string | undefined | null): string | null {
  if (!ref) return null;
  const tail = ref.slice(-UUID_LENGTH);
  if (!UUID_PATTERN.test(tail)) return null;
  const prefix = ref.slice(0, -UUID_LENGTH);
  if (prefix !== '' && !prefix.endsWith('-')) return null;
  return tail.toLowerCase();
}

/** `{slug}-{id}`, or the bare id when there is no slug. */
export function organiserRef({ id, slug }: OrganiserRefSource): string {
  return slug ? `${slug}-${id}` : id;
}

/** The new profile URL. */
export function organiserPath(source: OrganiserRefSource): string {
  return `/organiser/${organiserRef(source)}`;
}
