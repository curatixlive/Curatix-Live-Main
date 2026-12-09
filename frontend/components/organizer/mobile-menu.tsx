'use client';

import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, Menu } from 'lucide-react';
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '@/components/ui';
import { SidebarNav } from './sidebar-nav';
import { cn } from '@/lib/utils/cn';

/**
 * THE PHONE'S WAY TO EVERYTHING THE BOTTOM BAR HAS NO ROOM FOR.
 *
 * Below `lg` the sidebar does not exist and the bottom bar holds five
 * destinations, so Bookings, Customers, Promotions, Payouts, Refunds, Campaigns
 * and the rest were reachable only by finding the sections grid on the
 * dashboard landing — and once on any one of them there was no way to the next
 * without going back first. This is the three-line button that opens the whole
 * list from any screen, and a back button beside it for the screens that are
 * not the landing.
 *
 * It reads `ORGANIZER_SECTIONS`, the same list the sidebar and the ⌘K palette
 * read, so a section added there appears here with no further change.
 */
export function MobileMenu({ variant = 'icon' }: { variant?: 'icon' | 'tab' }) {
  const pathname = usePathname() ?? '';
  const [open, setOpen] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);

  // A drawer left open over the page you just asked for is the most common
  // mobile-dashboard annoyance: close on any navigation.
  React.useEffect(() => setOpen(false), [pathname]);

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        {variant === 'tab' ? (
          <button
            type="button"
            aria-label="Open menu"
            className={cn(
              'flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-2xl px-0 py-2 text-caption text-muted-foreground',
              'transition-colors duration-slow ease-out hover:text-foreground motion-reduce:transition-none',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            )}
          >
            <span aria-hidden className="inline-flex items-center justify-center px-3 py-0.5">
              <Menu className="size-5" />
            </span>
            <span className="max-w-full truncate">Menu</span>
          </button>
        ) : (
          <button
            type="button"
            aria-label="Open menu"
            className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-full text-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          >
            <Menu className="size-5" aria-hidden />
          </button>
        )}
      </DrawerTrigger>
      <DrawerContent
        ref={contentRef}
        side="left"
        bare
        hideClose
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // Radix FocusScope strips <a> links and auto-focuses the first <button>
          // ("Event"), drawing a focus border around it on open. Focus the drawer
          // container instead so keyboard navigation starts inside without
          // highlighting "Event".
          event.preventDefault();
          contentRef.current?.focus({ preventScroll: true });
        }}
        className="w-[68%] max-w-[15rem] border-white/10 bg-organizer-chrome text-white focus:outline-none sm:max-w-[16rem]"
      >
        <DrawerTitle className="border-b border-white/10 px-5 py-4 text-white">
          Organizer menu
        </DrawerTitle>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <SidebarNav pathname={pathname} onNavigate={() => setOpen(false)} />
        </div>
      </DrawerContent>
    </Drawer>
  );
}

/**
 * A way back, on every dashboard screen except the landing.
 *
 * `router.back()` when there is somewhere to go back to (the screen the
 * organizer actually came from), otherwise up to the dashboard: arriving on a
 * deep link or after a refresh leaves no history, and a back button that does
 * nothing is worse than none.
 */
export function BackButton() {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  if (pathname === '/dashboard') return null;
  return (
    <button
      type="button"
      aria-label="Go back"
      onClick={() => {
        if (typeof window !== 'undefined' && window.history.length > 1) router.back();
        else router.push('/dashboard');
      }}
      className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-full text-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
    >
      <ArrowLeft className="size-5" aria-hidden />
    </button>
  );
}
