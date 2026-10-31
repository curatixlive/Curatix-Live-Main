import { api } from './client';

export type GstProfile = {
  has_gst: boolean;
  gstin: string;
  legal_name: string;
  address: string;
  state: string;
  generate_invoices: boolean;
  gst_included: boolean;
  add_gst_on_top: boolean;
  gst_rate_bps: number;
};
export type Invoice = {
  id: string;
  number: string;
  booking_id: string;
  taxable_minor: number;
  gst_minor: number;
  gst_rate_bps: number;
  platform_fee_minor: number;
  total_minor: number;
  issued_at: string;
};

const base = (org: string) => `/organizations/${encodeURIComponent(org)}`;
export const fetchGstProfile = (org: string) => api.get<GstProfile>(`${base(org)}/billing`);
export const saveGstProfile = (org: string, body: GstProfile) =>
  api.put<GstProfile>(`${base(org)}/billing`, body);
export const fetchInvoices = (org: string) => api.get<{ data: Invoice[] }>(`${base(org)}/invoices`);
