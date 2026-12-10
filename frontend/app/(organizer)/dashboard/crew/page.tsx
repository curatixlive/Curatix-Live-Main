import { redirect } from 'next/navigation';

/** Crew moved into the Team tab. Old links and bookmarks land on the right half. */
export default function OrganizerCrewPage() {
  redirect('/dashboard/team?tab=crew');
}
