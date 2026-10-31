import { api } from './client';
import type { WhatsappPrice } from '@/lib/wallet/price';

export type PayoutSettings = {
  instant_enabled: boolean;
  instant_fee_bps: number;
  gst_bps: number;
  min_payout_minor: number;
  whatsapp_regular_price_minor: number;
  whatsapp_price_minor: number;
};

export type AdminPayoutRow = {
  id: string;
  kind: string;
  amount_minor: number;
  fee_minor: number;
  gst_minor: number;
  net_minor: number;
  status: string;
  process_after: string;
  provider_ref: string;
  error: string;
  created_at: string;
  paid_at: string | null;
  organization_id: string;
  organization_name: string;
};

export const fetchPayoutSettings = () => api.get<PayoutSettings>('/admin/payout-settings');
export const savePayoutSettings = (values: PayoutSettings) =>
  api.put<PayoutSettings>('/admin/payout-settings', values);
export const fetchAdminPayouts = (status?: string) =>
  api
    .get<{
      data: AdminPayoutRow[];
    }>(`/admin/wallet-payouts${status ? `?status=${encodeURIComponent(status)}` : ''}`)
    .then((r) => r.data);

export type { WhatsappPrice };
