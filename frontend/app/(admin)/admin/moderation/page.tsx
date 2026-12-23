import type { Metadata } from 'next';
import { ModerationQueue } from '@/components/admin/moderation';

export const metadata: Metadata = { title: 'All events' };

export default function AdminModerationQueuePage() {
  return (
    <>
      <h1 className="sr-only">All events</h1>
      <ModerationQueue />
    </>
  );
}
