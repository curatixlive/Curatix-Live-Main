import * as React from 'react';
import { PayoutsAdmin } from '@/components/admin/payouts-admin';

export default function Page() {
  return (
    <React.Suspense fallback={null}>
      <PayoutsAdmin />
    </React.Suspense>
  );
}
