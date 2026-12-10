import { redirect } from 'next/navigation';

/** Payouts moved in beside Refunds. Old links and bookmarks land on the right half. */
export default function OrganizerPayoutsPage() {
  redirect('/dashboard/refunds?view=payouts');
}
