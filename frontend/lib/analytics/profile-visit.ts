import { API_ROOT } from '@/lib/api/client';

/**
 * The browser half of an organiser profile's visit count.
 *
 * The page must NEVER depend on this: it fires from an effect after hydration,
 * is fire-and-forget, and swallows every failure (blocked, offline, a 5xx, a
 * throwing `sessionStorage`). Three layers keep it from over-counting:
 *
 * 1. an in-memory guard marks the organisation BEFORE sending, so React Strict
 *    Mode's mount → unmount → mount sends ONE beacon;
 * 2. `sessionStorage` suppresses a repeat within half an hour per tab (a reload
 *    is the same person looking again);
 * 3. each visit carries a `beacon_id` the server accepts once, so a retried or
 *    replayed request is counted once there too.
 *
 * No account, token or device id is sent.
 */

export const PROFILE_VISIT_TTL_MS = 30 * 60 * 1000;
const KEY_PREFIX = 'pv:';
const inFlight = new Set<string>();

export const profileVisitEndpoint = (organizationId: string) =>
  `${API_ROOT}/organizations/${encodeURIComponent(organizationId)}/engagement`;

function newBeaconId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Non-secure contexts: still unique enough for a dedupe key.
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );
}

function recentlyCounted(organizationId: string, now: number): boolean {
  try {
    const raw = window.sessionStorage.getItem(KEY_PREFIX + organizationId);
    return raw !== null && now - Number(raw) < PROFILE_VISIT_TTL_MS;
  } catch {
    return false;
  }
}

function remember(organizationId: string, now: number) {
  try {
    window.sessionStorage.setItem(KEY_PREFIX + organizationId, String(now));
  } catch {
    /* private mode: the in-memory guard still holds for this page load */
  }
}

/** Returns true when a beacon was dispatched (for tests); never throws. */
export function recordProfileVisit(organizationId: string, now = Date.now()): boolean {
  try {
    if (typeof window === 'undefined' || !organizationId) return false;
    if (inFlight.has(organizationId) || recentlyCounted(organizationId, now)) return false;
    inFlight.add(organizationId);
    remember(organizationId, now);

    const url = profileVisitEndpoint(organizationId);
    const body = JSON.stringify({ beacon_id: newBeaconId() });
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
      credentials: 'omit',
    }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/** Test seam only. */
export function resetProfileVisitGuard() {
  inFlight.clear();
}

const playedRecently = new Map<string, number>();

/**
 * One DELIBERATE play of a showcased video — called from the press handler,
 * never on load and never for an autoplay. A video is counted once per tab per
 * half hour (replaying it is the same viewer), and each beacon carries its own
 * `beacon_id` so the server dedupes a retried request. Nothing personal is sent.
 */
export function recordVideoPlay(
  organizationId: string,
  videoId: string,
  now = Date.now(),
): boolean {
  try {
    if (typeof window === 'undefined' || !organizationId || !videoId) return false;
    const key = `${organizationId}:${videoId}`;
    const last = playedRecently.get(key);
    if (last !== undefined && now - last < PROFILE_VISIT_TTL_MS) return false;
    playedRecently.set(key, now);
    void fetch(profileVisitEndpoint(organizationId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ beacon_id: newBeaconId(), kind: 'video_play' }),
      keepalive: true,
      credentials: 'omit',
    }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/** Test seam only. */
export function resetVideoPlayGuard() {
  playedRecently.clear();
}
