import * as React from 'react';
import { SupportDesk } from '@/components/admin/support-desk';

export default function Page() {
  return (
    <>
      <h1 className="sr-only">Bookings and support</h1>
      <React.Suspense fallback={null}>
        <SupportDesk />
      </React.Suspense>
    </>
  );
}
