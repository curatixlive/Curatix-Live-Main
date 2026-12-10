'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { SegmentedControl } from '@/components/ui';
import { CrewRoster } from './crew';
import { TeamManager } from './team';

/**
 * Team and crew, one tab.
 *
 * Two different things with one home: the TEAM runs the events (access, what
 * each person can see) and the CREW is who is on stage (a reusable roster the
 * event wizard picks from). They used to be two sidebar items; the switch is in
 * the page now, and it lives in the URL (`?tab=crew`) so a link to either half
 * survives a reload and the old `/dashboard/crew` can redirect into it.
 */
type Tab = 'team' | 'crew';

export function TeamAndCrew() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const tab: Tab = search.get('tab') === 'crew' ? 'crew' : 'team';

  const choose = (next: string) => {
    const params = new URLSearchParams(search.toString());
    if (next === 'crew') params.set('tab', 'crew');
    else params.delete('tab');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  return (
    <div className="flex flex-col gap-block">
      <SegmentedControl
        aria-label="Team or crew"
        value={tab}
        onValueChange={choose}
        options={[
          { value: 'team', label: 'Team' },
          { value: 'crew', label: 'Crew' },
        ]}
        className="self-start"
      />
      {tab === 'crew' ? <CrewRoster /> : <TeamManager />}
    </div>
  );
}
