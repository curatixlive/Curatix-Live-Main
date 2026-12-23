'use client';

import * as React from 'react';
import { recordProfileVisit } from '@/lib/analytics/profile-visit';

/**
 * Counts one visit to an organiser's public profile. Renders nothing, runs
 * after hydration, and can fail without the page ever knowing — see
 * `lib/analytics/profile-visit.ts`. Mounted only by the public profile layout,
 * so an organiser previewing their own page inside the dashboard is not counted.
 */
export function ProfileBeacon({ organizationId }: { organizationId: string }) {
  React.useEffect(() => {
    recordProfileVisit(organizationId);
  }, [organizationId]);
  return null;
}
