/**
 * Where an organiser URL should end up — pure, so every case is a unit test.
 *
 * Inputs are a request pathname and the organiser's CURRENT `{id, slug}`.
 * Output is the canonical pathname, or null when the request already is it.
 *
 * Cases (the UUID is the identity, the slug is decoration):
 *   /organizers/{uuid}[/sub]          -> /organiser/{slug}-{uuid}[/sub]   (legacy path)
 *   /organiser/{old-slug}-{uuid}[/sub] -> /organiser/{slug}-{uuid}[/sub]   (renamed)
 *   /organiser/{uuid}[/sub]           -> /organiser/{slug}-{uuid}[/sub]   (slug now exists)
 *   /organiser/{slug}-{uuid}          -> null (200)
 *   no slug: the bare uuid IS canonical, so /organiser/{uuid} -> null (no loop)
 */
import { organiserRef, parseOrganiserRef } from '@/lib/community/ref';

/** The legacy tab said "ratings"; the new one says "reviews". */
const LEGACY_SUBPATHS: Record<string, string> = { ratings: 'reviews' };

export function organiserCanonicalPath(
  pathname: string,
  org: { id: string; slug?: string | null },
): string | null {
  const legacy = pathname.startsWith('/organizers/');
  const prefix = legacy ? '/organizers/' : '/organiser/';
  const [first, ...rest] = pathname.slice(prefix.length).split('/');
  if (parseOrganiserRef(first) === null) return null;
  const subpath = legacy ? rest.map((s) => LEGACY_SUBPATHS[s] ?? s) : rest;
  const target = ['/organiser', organiserRef(org), ...subpath].join('/');
  return target === pathname ? null : target;
}

/** A legacy segment must be exactly a uuid; anything else is not an organiser. */
export function isLegacyOrganiserId(segment: string | undefined): boolean {
  return Boolean(segment) && segment!.length === 36 && parseOrganiserRef(segment) !== null;
}
