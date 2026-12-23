'use client';

import * as React from 'react';
import { LazyMotion, MotionConfig, domAnimation, m, useInView, type Variants } from 'framer-motion';

/**
 * The profile animation kit. Rules, all of them load-bearing:
 *
 * - transform + opacity ONLY (compositor-friendly, no layout thrash on mobile);
 * - 250–450 ms, ease-out, nothing that bounces or loops;
 * - `LazyMotion` + `domAnimation` + the `m` component, so the feature bundle
 *   is the small one and loads with the profile rather than with the site;
 * - `MotionConfig reducedMotion="user"` turns transform/layout animation off
 *   for visitors who asked the OS for less motion;
 * - reveals run ONCE (`once: true`) and counts run once per mount, so nothing
 *   replays when somebody switches tab or scrolls back up.
 */

export const DURATION = 0.4;
export const EASE = [0.22, 1, 0.36, 1] as const;

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}

const container: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.08, delayChildren: 0.04 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 14 },
  shown: { opacity: 1, y: 0, transition: { duration: DURATION, ease: EASE } },
};

/** A group whose `RevealItem` children fade up in sequence, once, on scroll. */
export function Reveal({
  children,
  className,
  as = 'div',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'div' | 'ul' | 'section';
}) {
  const Tag = m[as];
  return (
    <Tag
      className={className}
      variants={container}
      initial="hidden"
      whileInView="shown"
      viewport={{ once: true, amount: 0.15 }}
    >
      {children}
    </Tag>
  );
}

export function RevealItem({
  children,
  className,
  as = 'div',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'div' | 'li';
}) {
  const Tag = m[as];
  return (
    <Tag className={className} variants={item}>
      {children}
    </Tag>
  );
}

/** A one-shot entrance for the profile header (runs on mount, never again). */
export function Entrance({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION, ease: EASE, delay }}
    >
      {children}
    </m.div>
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Counts from 0 up to `value` ONCE, when the element first scrolls into view.
 *
 * Server and first client render show the FINAL value (so there is no
 * hydration mismatch, no flash of zero, and no-JS / reduced-motion visitors
 * simply see the number). The animation then restarts from 0 only if motion is
 * allowed. `Intl` formatting is applied by the caller.
 */
export function useCountUp(value: number, durationMs = 900) {
  const ref = React.useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const [shown, setShown] = React.useState(value);
  const ran = React.useRef(false);

  React.useEffect(() => {
    if (!inView || ran.current) return;
    ran.current = true;
    if (prefersReducedMotion() || value <= 0) {
      setShown(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    setShown(0);
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(value * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [inView, value, durationMs]);

  // If the number changes later (a follow), follow it without re-running the intro.
  React.useEffect(() => {
    if (ran.current) setShown(value);
  }, [value]);

  return { ref, shown };
}

export function CountUp({ value, className }: { value: number; className?: string }) {
  const { ref, shown } = useCountUp(value);
  return (
    <span ref={ref} className={className}>
      {shown.toLocaleString('en-IN')}
    </span>
  );
}
