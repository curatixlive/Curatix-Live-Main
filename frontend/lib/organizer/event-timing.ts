/**
 * Is an event already over — the one question the publish gate asks of its
 * dates. Mirrors `_require_future_start` / `NO_END_GRACE` in
 * apps/events/publish_checks.py: the end time when there is one, otherwise a
 * day after the start. A start time that merely passed is NOT over; refusing
 * it blocked organisers from changing a price on an event nobody had finished.
 */
export const NO_END_GRACE_MS = 24 * 60 * 60 * 1000;

export function eventIsOver(
  startsAt: string | null | undefined,
  endsAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  const overAt = endsAt
    ? Date.parse(endsAt)
    : startsAt
      ? Date.parse(startsAt) + NO_END_GRACE_MS
      : Number.NaN;
  return Number.isFinite(overAt) && overAt <= now;
}
