const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function label(iso: string, withYear: boolean): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

/**
 * The caption under a chart of a CHOSEN range: "1 Dec – 5 Dec 2026".
 *
 * It said "5 days to 2026-12-05" before — a length plus a raw ISO string,
 * which names the end of the window and makes the reader work out the start.
 * The window is `days` inclusive days ending on `end`, so the start is
 * `end - (days - 1)`. The year is shown once, on the end, unless the window
 * crosses a year boundary, where both ends carry it.
 */
export function rangeCaption(days: number, end: string): string {
  const endMs = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(endMs) || days < 1) return `${days} days to ${end}`;
  const start = new Date(endMs - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const crosses = start.slice(0, 4) !== end.slice(0, 4);
  return `${label(start, crosses)} – ${label(end, true)}`;
}
