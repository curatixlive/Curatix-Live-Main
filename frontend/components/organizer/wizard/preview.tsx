'use client';

import * as React from 'react';
import { Eye, Monitor, Smartphone } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { EventPageBody } from '@/components/event/event-page-body';
import type { EventContent } from '@/lib/api/event-content';
import { draftToPreview } from '@/lib/organizer/wizard/preview-event';
import type { Draft } from '@/lib/organizer/wizard/model';

/**
 * The preview IS the event page.
 *
 * ── WHAT THIS REPLACED, AND WHY ───────────────────────────────────────────
 *
 * This used to be a hand-drawn impression: the attendee CARD, four pricing
 * stat tiles, a quick-facts list and a mock Google result. It mirrored the
 * card faithfully — but the card is not what an organizer is about to publish.
 * The question before pressing Submit is *what will people see when they open
 * this*, and the answer is a page, not a tile.
 *
 * Maintaining a second drawing of that page had already cost accuracy: the
 * search snippet claimed to apply the same metadata fallback chain as
 * `generateMetadata` and did not, and the Average price tile was an unweighted
 * mean of tier prices — a number nobody is ever charged.
 *
 * So it renders `EventPageBody`, the exact component `app/(site)/events/[id]`
 * renders, fed by `draftToPreview` which shapes the local draft the way the API
 * would return it. Same gallery, same badges, same countdown, same ticket
 * panel, same "only render what the organiser supplied" rules. There is no
 * longer a layout that can be right in one place and wrong in the other.
 *
 * ── IT IS SCALED, NOT SIMPLIFIED ──────────────────────────────────────────
 *
 * The pane is a few hundred pixels wide; the page is designed for a viewport.
 * Rendering a squeezed variant would preview a layout nobody gets, so the body
 * is laid out at a real desktop width and scaled down with a transform. What is
 * on screen is geometrically the desktop page: the two-column grid with the
 * sticky ticket rail, because that is what most of the audience will see.
 *
 * `transform` scales paint, not layout, so the inner tree still lays out at
 * `PREVIEW_WIDTH` and every breakpoint resolves as it would on a desktop. The
 * wrapper's height is corrected by the same factor, so the pane scrolls the
 * real distance instead of leaving a long blank tail.
 */

/** The viewport the preview pretends to be — past the `lg` (1024px) breakpoint
 *  where the ticket rail becomes sticky, so the two-column page is what shows. */
const PREVIEW_WIDTH = 1180;

/** The phone the mobile preview pretends to be: a real 390 x 780 viewport inside
 *  an iframe, so every breakpoint resolves exactly as it would on a handset. */
const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 780;
const PHONE_BEZEL = 8;

type Device = 'laptop' | 'mobile';

/** The tallest the pane gets while zoomed on one field's counterpart. */
const ZOOM_HEIGHT = 420;
/** Never magnify past this — beyond it the page's own text turns to mush. */
const ZOOM_MAX = 1.5;

/**
 * Which part of the PREVIEW the focused form field changes. Returns a selector
 * into the preview tree, or null for a field with no visible counterpart (the
 * pane then shows the whole page again). The page is the real `EventPageBody`,
 * so these are its own landmarks — nothing was added to it for this.
 */
function previewTargetFor(field: Element): string | null {
  const zone = field.closest('[data-preview]')?.getAttribute('data-preview');
  if (zone === 'tickets') return '#tickets';
  if (zone === 'media') return '#scene-photos, img';
  const id = field.id;
  if (id === 'event-title' || id === 'event-seo-title') return 'h1';
  if (id.startsWith('event-description') || id === 'event-short-description') {
    return '#scene-about';
  }
  if (id === 'event-seo-description') return 'h1';
  if (/^event-(venue|city|address|state|postal|maps-link|location)/.test(id)) {
    return '#scene-venue, h1';
  }
  if (/^event-(age|language|accessibility|highlights|guidelines)/.test(id)) {
    return '#scene-about';
  }
  if (id === 'event-category') return 'h1';
  // Fields that live in the event-information rows (running order, FAQs and
  // the policies) all render inside the page's "Event information" section.
  if (/^(timeline-|faq-|question-)/.test(id) || /-(title|body)$/.test(id)) {
    return /^question-/.test(id) ? '#tickets' : '#scene-venue';
  }
  // Date, time and session fields change the date line under the title.
  if (/^(schedule-|single-session|session-|builder-|apply-|recurrence-)/.test(id)) {
    return 'h1';
  }
  if (/^(quick-crew|crew-)/.test(id)) return '#lineup-heading, #scene-about';
  if (/^(coupon-|access-code|invite-)/.test(id)) return '#tickets';
  if (/^video-/.test(id)) return '#scene-photos, img';
  // Anything else: ask the card it sits in. The card carries its own title,
  // so a control with no id (a chip, a switch, a button) still zooms to the
  // part of the page it changes.
  const card = field.closest('[data-card-title]')?.getAttribute('data-card-title') ?? '';
  const t = card.toLowerCase();
  if (/ticket|price|pricing|group|phase|coupon|access|buyer|question/.test(t)) return '#tickets';
  if (/photo|gallery|cover|image|video|poster|media/.test(t)) return '#scene-photos, img';
  if (/crew|stage|lineup|team/.test(t)) return '#lineup-heading, #scene-about';
  if (/faq|schedule|running|timeline|polic|refund|term/.test(t)) return '#scene-venue';
  if (/tag|categor|type|title/.test(t)) return 'h1';
  if (/venue|location|map|address/.test(t)) return '#scene-venue, h1';
  if (/date|time|session|when/.test(t)) return 'h1';
  if (/description|about|detail|language|age|access|guideline|highlight|include/.test(t)) {
    return '#scene-about';
  }
  return null;
}

export function LivePreview({
  draft,
  organizationName,
  content: extraContent,
  mobileSrc,
}: {
  draft: Draft;
  organizationName: string;
  content?: Partial<EventContent>;
  /** The embeddable preview page. When given, a laptop / mobile switch appears. */
  mobileSrc?: string;
}) {
  const [device, setDevice] = React.useState<Device>('laptop');
  /**
   * `now` is pinned per render pass rather than read on every call inside the
   * mapper, so the phase badge, the countdown and the derived "from" price all
   * agree on one instant. It refreshes on any draft edit — often enough for a
   * preview, and never mid-paint.
   */
  const { event, tiers, content } = React.useMemo(
    () => draftToPreview(draft, organizationName, Date.now(), extraContent),
    [draft, organizationName, extraContent],
  );

  const frame = React.useRef<HTMLDivElement>(null);
  const inner = React.useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = React.useState<number | null>(null);
  const [innerHeight, setInnerHeight] = React.useState(0);

  // The frame's own width decides the scale, MEASURED rather than assumed: the
  // pane is a sticky aside at `xl` and a full-width drawer below it, which are
  // very different widths for the same component.
  React.useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    setWidth(node.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, []);

  // The unscaled height of the page, so the wrapper can reserve exactly that
  // times the scale and the pane does not scroll past a blank region.
  React.useEffect(() => {
    const node = inner.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setInnerHeight(entry.contentRect.height));
    observer.observe(node);
    setInnerHeight(node.getBoundingClientRect().height);
    return () => observer.disconnect();
  }, [event, tiers, content]);

  const scale = width ? Math.min(1, width / PREVIEW_WIDTH) : null;
  const phoneOuterWidth = PHONE_WIDTH + PHONE_BEZEL * 2;
  const phoneOuterHeight = PHONE_HEIGHT + PHONE_BEZEL * 2;
  const phoneScale = width ? Math.min(1, width / phoneOuterWidth) : null;

  // ── ZOOM TO WHAT IS BEING EDITED ──────────────────────────────────────────
  // Focus decides the target, so it follows the cursor with no wiring in any
  // step. Positions are read from the DOM in UNSCALED space (offset from the
  // inner root), so they are right at any pane width.
  const [zoom, setZoom] = React.useState<{ z: number; x: number; y: number } | null>(null);
  const [target, setTarget] = React.useState<string | null>(null);

  React.useEffect(() => {
    const onFocus = (event: FocusEvent) => {
      const el = event.target as Element | null;
      if (!el || !el.matches?.('input, textarea, select, [contenteditable], [role="combobox"]')) {
        return;
      }
      if (frame.current?.contains(el)) return;
      setTarget(previewTargetFor(el));
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);

  React.useLayoutEffect(() => {
    const root = inner.current;
    if (!target || !root || !width || !scale) return setZoom(null);
    const node = root.querySelector<HTMLElement>(target);
    if (!node) return setZoom(null);
    const a = root.getBoundingClientRect();
    const b = node.getBoundingClientRect();
    // Divide by the scale CURRENTLY applied (zoomed or not), read off the root.
    const applied = a.width / PREVIEW_WIDTH || scale;
    const left = (b.left - a.left) / applied;
    const top = (b.top - a.top) / applied;
    const w = Math.max(b.width / applied, 1);
    const z = Math.min(ZOOM_MAX, Math.max(scale, (width * 0.9) / w));
    setZoom({ z, x: -left * z + width * 0.05, y: -top * z + 16 });
  }, [target, width, scale, event, tiers, content, innerHeight]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-caption uppercase tracking-wide text-foreground-subtle">
          <Eye className="size-3.5" aria-hidden />
          Preview — the page as attendees will see it
        </p>
        {mobileSrc ? <DeviceSwitch device={device} onChange={setDevice} /> : null}
      </div>

      {/* A PICTURE of a page, not a page. Nothing inside is a real
          destination, so `inert` keeps a keyboard from walking into a scaled
          clone of the site and getting stranded in links that go nowhere —
          and it makes the whole subtree invisible to assistive tech, which is
          right: a screen-reader user gets the wizard's own fields and the
          Review step's checklist, not a duplicate of the page read aloud. */}
      <div
        ref={frame}
        className={cn(
          'overflow-hidden rounded-xl border border-border',
          device === 'mobile' ? 'bg-muted' : 'bg-background',
        )}
        role={device === 'mobile' ? undefined : 'img'}
        aria-label={
          device === 'mobile' ? undefined : `Preview of the event page for ${event.title}`
        }
      >
        {device === 'mobile' && mobileSrc ? (
          <div
            className="mx-auto"
            style={{
              height: phoneOuterHeight * (phoneScale ?? 1),
              width: phoneOuterWidth * (phoneScale ?? 1),
            }}
          >
            <div
              className="rounded-[2.25rem] bg-ink-900"
              style={{
                width: phoneOuterWidth,
                height: phoneOuterHeight,
                padding: PHONE_BEZEL,
                transform: phoneScale ? `scale(${phoneScale})` : undefined,
                transformOrigin: 'top left',
              }}
            >
              <iframe
                title={`Mobile preview of ${event.title}`}
                src={mobileSrc}
                width={PHONE_WIDTH}
                height={PHONE_HEIGHT}
                className="block rounded-[1.75rem] bg-background"
              />
            </div>
          </div>
        ) : null}
        <div
          hidden={device === 'mobile'}
          style={
            scale
              ? { height: zoom ? ZOOM_HEIGHT : innerHeight * scale, transition: 'height 250ms' }
              : undefined
          }
          className={zoom ? 'relative overflow-hidden' : undefined}
        >
          <div
            // `inert` IS SET IMPERATIVELY, and that is not a style choice.
            //
            // Neither JSX spelling is right in both Reacts this app runs on. A
            // bare `inert` is `inert={true}`, which React 18 does not know — it
            // warns and DROPS it. `inert=""` is what React 18 passes through,
            // but the App Router runs Next's own React 19, where an empty
            // string for a boolean attribute is `false` — it warns and drops
            // it again. Either way the attribute never reached the DOM, so the
            // keyboard trap this block describes did not exist: tab walked
            // straight into a scaled clone of the event page and got stranded
            // in links that go nowhere. Setting it on the node works under any
            // version, and it is valid HTML that React's types predate.
            ref={(node) => {
              inner.current = node;
              node?.setAttribute('inert', '');
            }}
            style={{
              width: PREVIEW_WIDTH,
              transform: zoom
                ? `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.z})`
                : scale
                  ? `scale(${scale})`
                  : undefined,
              transformOrigin: 'top left',
              transition: 'transform 300ms ease-out',
            }}
          >
            <EventPageBody event={event} tiers={tiers} content={content} preview />
          </div>
        </div>
      </div>
    </div>
  );
}

/** A sliding two-way switch: the knob glides under the chosen device. */
function DeviceSwitch({ device, onChange }: { device: Device; onChange: (next: Device) => void }) {
  const options: { id: Device; label: string; Icon: typeof Monitor }[] = [
    { id: 'laptop', label: 'Laptop', Icon: Monitor },
    { id: 'mobile', label: 'Mobile', Icon: Smartphone },
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Preview device"
      className="relative flex shrink-0 rounded-full bg-muted p-1"
    >
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-background shadow-sm transition-transform duration-base ease-out motion-reduce:transition-none',
          device === 'mobile' && 'translate-x-full',
        )}
      />
      {options.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={device === id}
          onClick={() => onChange(id)}
          className={cn(
            'relative z-[1] inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-caption font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            device === id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="size-4" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}
