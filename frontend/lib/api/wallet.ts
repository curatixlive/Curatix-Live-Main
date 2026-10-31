import { api } from './client';

export type PayoutAccount = {
  status: 'pending' | 'verified' | 'rejected';
  rejection_reason: string;
  account_holder: string;
  account_last4: string;
  ifsc: string;
  pan_last4: string;
  business_type: string;
  gstin: string;
  submitted_at: string;
  verified_at: string | null;
};
export type WalletBalances = {
  withdrawable: number;
  pending: number;
  earned: number;
  refunded: number;
};
export type WalletEntry = {
  id: string;
  kind: string;
  amount_minor: number;
  available_at: string;
  description: string;
  created_at: string;
  event_title: string;
};
export type WalletPayout = {
  id: string;
  kind: 'general' | 'instant';
  amount_minor: number;
  fee_minor: number;
  gst_minor: number;
  net_minor: number;
  status: string;
  process_after: string;
  error: string;
  created_at: string;
  paid_at: string | null;
};
export type WalletSettings = {
  instant_enabled: boolean;
  instant_fee_bps: number;
  gst_bps: number;
  min_payout_minor: number;
};
export type Wallet = {
  organization_id: string;
  account: PayoutAccount | null;
  balances: WalletBalances;
  entries: WalletEntry[];
  payouts: WalletPayout[];
  settings: WalletSettings;
};
export type KycInput = {
  account_holder: string;
  account_number: string;
  account_number_confirm: string;
  ifsc: string;
  pan: string;
  business_type: string;
  gstin?: string;
  phone?: string;
};
export type PayoutQuote = {
  amount_minor: number;
  kind: 'general' | 'instant';
  fee_minor: number;
  gst_minor: number;
  net_minor: number;
};

export const BUSINESS_TYPES = [
  'Individual',
  'Proprietorship',
  'Partnership',
  'Private Limited',
  'Public Limited',
  'LLP',
  'Trust',
  'Society',
  'NGO',
] as const;

const base = (org: string) => `/organizations/${encodeURIComponent(org)}/wallet`;

export const fetchWallet = (org: string) => api.get<Wallet>(base(org));
export const submitKyc = (org: string, body: KycInput) => api.post<PayoutAccount>(`${base(org)}/kyc`, body);
export const refreshKyc = (org: string) => api.post<PayoutAccount>(`${base(org)}/kyc/refresh`, {});
export const quotePayout = (org: string, amount_minor: number, kind: 'general' | 'instant') =>
  api.post<PayoutQuote>(`${base(org)}/payouts`, { amount_minor, kind, preview: true });
export const requestPayout = (org: string, amount_minor: number, kind: 'general' | 'instant') =>
  api.post<WalletPayout>(`${base(org)}/payouts`, { amount_minor, kind });
