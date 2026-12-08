'use client';

import { AccountMenu } from '@/components/account/account-menu';

/**
 * The operator's account control.
 *
 * It is the SAME Profile drawer the customer site and the organiser dashboard
 * open, not a third popover: one account experience for customer, organiser and
 * operator, with the scope switcher, the attendee-site link and Sign out in the
 * same places. The operator-only entries (Console) are decided inside
 * `AccountMenu` from the account's own staff flag.
 */
export function UserMenu() {
  return <AccountMenu variant="avatar" />;
}
