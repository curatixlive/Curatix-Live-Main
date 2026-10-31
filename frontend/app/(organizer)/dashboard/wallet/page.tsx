import * as React from 'react';
import type { Metadata } from 'next';
import { WalletPage } from '@/components/organizer/wallet';

export const metadata: Metadata = { title: 'Wallet' };

export default function Page() {
  return <WalletPage />;
}
