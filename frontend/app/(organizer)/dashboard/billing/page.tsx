import * as React from 'react';
import type { Metadata } from 'next';
import { BillingPage } from '@/components/organizer/billing';

export const metadata: Metadata = { title: 'Billing and GST' };

export default function Page() {
  return <BillingPage />;
}
