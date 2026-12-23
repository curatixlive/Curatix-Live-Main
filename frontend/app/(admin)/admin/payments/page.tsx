import * as React from 'react';
import { PaymentsConsole } from '@/components/admin/payments';

export default function Page() {
  return (
    <>
      <h1 className="sr-only">Payments</h1>
      <React.Suspense fallback={null}>
        <PaymentsConsole />
      </React.Suspense>
    </>
  );
}
