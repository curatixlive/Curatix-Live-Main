'use client';

import { Star } from 'lucide-react';
import { m } from 'framer-motion';
import { cn } from '@/lib/utils/cn';

/** Five stars that pop in one after another, once, when first scrolled to. */
export function RatingStars({
  value,
  className,
  size = 'size-5',
}: {
  value: number;
  className?: string;
  size?: string;
}) {
  const full = Math.round(value);
  return (
    <m.span
      role="img"
      aria-label={`${value.toFixed(1)} out of 5`}
      className={cn('inline-flex items-center gap-0.5', className)}
      initial="hidden"
      whileInView="shown"
      viewport={{ once: true, amount: 0.8 }}
      variants={{ hidden: {}, shown: { transition: { staggerChildren: 0.07 } } }}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <m.span
          key={n}
          aria-hidden
          variants={{
            hidden: { opacity: 0, scale: 0.6 },
            shown: { opacity: 1, scale: 1, transition: { duration: 0.3 } },
          }}
        >
          <Star
            className={cn(size, n <= full ? 'fill-current text-warning' : 'text-border')}
            aria-hidden
          />
        </m.span>
      ))}
    </m.span>
  );
}

/** One distribution bar that fills to its share once, when first scrolled to. */
export function RatingBar({ pct }: { pct: number }) {
  return (
    <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
      <m.span
        className="block h-full origin-left rounded-full bg-warning"
        style={{ width: `${pct}%` }}
        initial={{ scaleX: 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true, amount: 0.8 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      />
    </span>
  );
}
