import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge, taught our custom design-token scales so conflicting utilities
 * resolve correctly (e.g. `text-h1` overrides `text-body`; `shadow-glow` is in
 * the shadow group). Keeps className composition predictable across components.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            'display',
            'h1',
            'h2',
            'h3',
            'h4',
            'body-lg',
            'body',
            'body-sm',
            'label',
            'caption',
          ],
        },
      ],
      // The control-height tokens. tailwind-merge only knows numeric and
      // arbitrary `h-*` values, so `h-control` passed to a `size="sm"` Button
      // did NOT replace the size's `h-control-sm` — both classes shipped and the
      // stylesheet's order decided. On a phone that left every "44px" override in
      // the console at 36px.
      h: [{ h: ['control', 'control-sm', 'control-lg'] }],
      'min-h': [{ 'min-h': ['control', 'control-sm', 'control-lg'] }],
      w: [{ w: ['control', 'control-sm', 'control-lg'] }],
      shadow: [{ shadow: ['sm', 'md', 'lg', 'xl', 'glow', 'none'] }],
      // The named layers. Without them `z-drawer z-popover` kept BOTH classes
      // and the stylesheet's order, not the className, decided which applied.
      z: [{ z: ['sticky', 'dropdown', 'drawer', 'modal', 'popover', 'toast', 'tooltip'] }],
    },
  },
});

/** Compose and de-conflict Tailwind classes. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
