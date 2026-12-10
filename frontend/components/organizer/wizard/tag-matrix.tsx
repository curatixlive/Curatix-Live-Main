'use client';

import * as React from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MAX_TAGS, TAG_DIMENSIONS, tagLabel } from '@/lib/events/taxonomy';
import { cn } from '@/lib/utils/cn';

/**
 * The tag picker — ONE dropdown, pick between seven and ten.
 *
 * It used to draw seven headed groups of chips (Who it suits, What happens…).
 * The owner asked for a single dropdown with no group headings, so every tag
 * is now one flat, searchable checklist and the chosen ones sit beneath as
 * removable chips. The WHY-NOT-A-MULTISELECT note below describes the old
 * design; the counter and the maximum behave exactly as before.
 *
 * ── WHY THIS IS NOT A MULTI-SELECT ────────────────────────────────────────
 *
 * Forty-two options in a dropdown is a scrolling list somebody reads once and
 * abandons. Drawn as seven labelled groups of chips, it is seven small
 * questions with obvious answers — and the grouping is the thing that makes a
 * minimum of seven reasonable rather than punitive, because it tells the
 * organiser where the next one should come from.
 *
 * ── THE COUNTER IS PROGRESS, NOT A GATE ───────────────────────────────────
 *
 * Nothing here refuses a save. The minimum is a PUBLISH blocker
 * (`publishBlockers`, mirroring the server's `_require_tags`), so this control
 * shows how far along somebody is and the review step is where it becomes a
 * requirement. Colouring the counter red on an untouched form would be telling
 * somebody they have made a mistake by arriving.
 *
 * The MAXIMUM does bite here, because it is the one the server refuses: past
 * ten, the remaining chips go disabled rather than silently ignoring a press.
 * A control that accepts a press and does nothing is worse than one that says
 * it is full.
 *
 * ── ORDER IS THE ORGANISER'S ──────────────────────────────────────────────
 *
 * A selected tag is appended and removal preserves the rest, so the stored
 * array keeps the order they were chosen in. Sorting would reshuffle the chips
 * on the event page every time somebody edited an unrelated field.
 */

export function TagMatrix({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const chosen = React.useMemo(() => new Set(value), [value]);
  const full = value.length >= MAX_TAGS;
  const [search, setSearch] = React.useState('');

  const all = React.useMemo(() => TAG_DIMENSIONS.flatMap((d) => d.tags), []);
  const shown = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? all.filter((t) => t.label.toLowerCase().includes(q)) : all;
  }, [all, search]);

  const toggle = (slug: string) => {
    if (chosen.has(slug)) {
      onChange(value.filter((tag) => tag !== slug));
      return;
    }
    if (full) return;
    onChange([...value, slug]);
  };

  return (
    <div className="flex flex-col gap-stack">
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-body-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-md"
          >
            <span className={value.length === 0 ? 'text-muted-foreground' : undefined}>
              {value.length === 0 ? 'Select tags' : `${value.length} selected`}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[22rem] max-w-[calc(100vw-2rem)] p-0">
          <div className="border-b border-border p-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tags"
              aria-label="Search tags"
              className="w-full rounded-lg bg-muted px-3 py-2 text-body-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <ul className="max-h-72 overflow-y-auto py-1">
            {shown.length === 0 ? (
              <li className="px-4 py-3 text-body-sm text-muted-foreground">No tags match.</li>
            ) : (
              shown.map((tag) => {
                const active = chosen.has(tag.value);
                // A selected row must stay pressable when FULL, or somebody who
                // picks ten cannot change their mind about any of them.
                const locked = full && !active;
                return (
                  <li key={tag.value}>
                    <button
                      type="button"
                      onClick={() => toggle(tag.value)}
                      disabled={locked}
                      aria-pressed={active}
                      title={
                        locked ? `You have picked ${MAX_TAGS} tags. Remove one first.` : undefined
                      }
                      className={cn(
                        'flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-body-sm hover:bg-muted',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                        locked && 'cursor-not-allowed opacity-40 hover:bg-transparent',
                      )}
                    >
                      {tag.label}
                      {active ? <Check className="size-4 text-primary" aria-hidden /> : null}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </PopoverContent>
      </Popover>

      <p className="text-body-sm text-muted-foreground" role="status" aria-live="polite">
        {value.length === 0 ? (
          <>Optional — tags help people find this event. Pick up to {MAX_TAGS}.</>
        ) : (
          <>
            <span className="font-medium text-foreground">
              {value.length} tag{value.length === 1 ? '' : 's'}
            </span>{' '}
            — up to {MAX_TAGS}.
          </>
        )}
      </p>

      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {value.map((slug) => (
            <li key={slug}>
              <button
                type="button"
                onClick={() => toggle(slug)}
                aria-label={`Remove ${tagLabel(slug) ?? slug}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-foreground bg-foreground px-3 py-1.5 text-body-sm text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {tagLabel(slug) ?? slug}
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
