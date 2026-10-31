'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '@/lib/api/errors';
import {
  fetchAdminPayouts,
  fetchPayoutSettings,
  savePayoutSettings,
  type AdminPayoutRow,
  type PayoutSettings,
} from '@/lib/api/payouts';
import { formatMoney } from '@/lib/discovery/format';
import {
  discountPct,
  instantPayoutBreakdown,
  percentToBps,
  rupeesToMinor,
} from '@/lib/wallet/price';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils/cn';

type Form = {
  enabled: boolean;
  fee: string;
  gst: string;
  min: string;
  regular: string;
  current: string;
};

const toForm = (s: PayoutSettings): Form => ({
  enabled: s.instant_enabled,
  fee: String(s.instant_fee_bps / 100),
  gst: String(s.gst_bps / 100),
  min: String(s.min_payout_minor / 100),
  regular: String(s.whatsapp_regular_price_minor / 100),
  current: String(s.whatsapp_price_minor / 100),
});

function fromForm(f: Form): PayoutSettings | null {
  const fee = percentToBps(f.fee, 10);
  const gst = percentToBps(f.gst, 28);
  const min = rupeesToMinor(f.min);
  const regular = rupeesToMinor(f.regular);
  const current = rupeesToMinor(f.current);
  if ([fee, gst, min, regular, current].some((v) => v === null)) return null;
  if (min! < 100 || regular! > 10000 || current! > 10000) return null;
  return {
    instant_enabled: f.enabled,
    instant_fee_bps: fee!,
    gst_bps: gst!,
    min_payout_minor: min!,
    whatsapp_regular_price_minor: regular!,
    whatsapp_price_minor: current!,
  };
}

function Field({
  id,
  label,
  hint,
  ...props
}: { id: string; label: string; hint?: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="decimal"
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...props}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-caption text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const card = 'flex flex-col gap-4 rounded-2xl border border-border bg-surface p-card shadow-sm';

export function PayoutsAdmin() {
  const client = useQueryClient();
  const settings = useQuery({
    queryKey: ['admin', 'payout-settings'],
    queryFn: fetchPayoutSettings,
  });
  const [form, setForm] = React.useState<Form | null>(null);
  React.useEffect(() => {
    if (settings.data && !form) setForm(toForm(settings.data));
  }, [settings.data, form]);

  const parsed = form ? fromForm(form) : null;
  const save = useMutation({
    mutationFn: (values: PayoutSettings) => savePayoutSettings(values),
    onSuccess: (saved) => {
      setForm(toForm(saved));
      void client.invalidateQueries({ queryKey: ['admin', 'payout-settings'] });
    },
  });

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  if (settings.isPending || !form) {
    return <p className="text-body-sm text-muted-foreground">Loading…</p>;
  }
  if (settings.isError) {
    return (
      <p role="alert" className="text-body-sm text-muted-foreground">
        {errorMessage(settings.error)}
      </p>
    );
  }

  const example = parsed
    ? instantPayoutBreakdown(100000, parsed.instant_fee_bps, parsed.gst_bps)
    : null;
  const pct = parsed
    ? discountPct(parsed.whatsapp_regular_price_minor, parsed.whatsapp_price_minor)
    : 0;

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed) save.mutate(parsed);
        }}
      >
        <section aria-labelledby="instant-title" className={card}>
          <h2 id="instant-title" className="text-h4">
            Instant payouts
          </h2>
          <div className="flex items-center gap-3">
            <Switch
              id="instant-enabled"
              checked={form.enabled}
              onCheckedChange={(enabled) => set({ enabled })}
            />
            <Label htmlFor="instant-enabled">
              {form.enabled ? 'Organisers can cash out instantly' : 'Instant payouts are off'}
            </Label>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              id="fee-pct"
              label="Fee (%)"
              hint="0 = free"
              value={form.fee}
              onChange={(e) => set({ fee: e.target.value })}
            />
            <Field
              id="gst-pct"
              label="GST on the fee (%)"
              value={form.gst}
              onChange={(e) => set({ gst: e.target.value })}
            />
            <Field
              id="min-payout"
              label="Minimum payout (₹)"
              hint="At least ₹1"
              value={form.min}
              onChange={(e) => set({ min: e.target.value })}
            />
          </div>
          <p className="text-body-sm text-muted-foreground" aria-live="polite">
            {example
              ? `₹1,000 instant payout → fee ${formatMoney(example.fee)} + GST ${formatMoney(example.gst)}, organiser receives ${formatMoney(example.net)}`
              : 'Enter a fee up to 10%, GST up to 28% and a minimum to see an example.'}
          </p>
        </section>

        <section aria-labelledby="wa-title" className={card}>
          <h2 id="wa-title" className="text-h4">
            WhatsApp campaign price
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="wa-regular"
              label="Regular price per message (₹)"
              value={form.regular}
              onChange={(e) => set({ regular: e.target.value })}
            />
            <Field
              id="wa-current"
              label="Current price per message (₹)"
              value={form.current}
              onChange={(e) => set({ current: e.target.value })}
            />
          </div>
          {parsed ? (
            <p className="text-body-sm" aria-live="polite">
              <span className="text-muted-foreground">Organisers see: </span>
              {pct > 0 ? (
                <>
                  <s className="text-muted-foreground">
                    {formatMoney(parsed.whatsapp_regular_price_minor)}
                  </s>{' '}
                  <strong>{formatMoney(parsed.whatsapp_price_minor)}</strong> per message ·{' '}
                  <span className="font-medium text-success">{pct}% off</span>
                </>
              ) : (
                <strong>{formatMoney(parsed.whatsapp_price_minor)} per message</strong>
              )}
            </p>
          ) : null}
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!parsed || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save settings'}
          </Button>
          {!parsed ? (
            <p className="text-caption text-muted-foreground">
              Fix the highlighted values to save.
            </p>
          ) : null}
          {save.isSuccess ? (
            <p role="status" className="text-body-sm text-muted-foreground">
              Saved.
            </p>
          ) : null}
          {save.isError ? (
            <p role="alert" className="text-danger text-body-sm">
              {errorMessage(save.error)}
            </p>
          ) : null}
        </div>
      </form>

      <PayoutsTable />
    </div>
  );
}

const STATUSES = ['all', 'failed', 'pending', 'paid'] as const;

function PayoutsTable() {
  const [status, setStatus] = React.useState<(typeof STATUSES)[number]>('all');
  const rows = useQuery({
    queryKey: ['admin', 'wallet-payouts', status],
    queryFn: () => fetchAdminPayouts(status === 'all' ? undefined : status),
  });
  // Failed first: they are the ones somebody has to act on.
  const sorted = React.useMemo(
    () =>
      [...(rows.data ?? [])].sort(
        (a, b) => Number(b.status === 'failed') - Number(a.status === 'failed'),
      ),
    [rows.data],
  );

  return (
    <section aria-labelledby="payouts-title" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="payouts-title" className="text-h4">
          Payout requests
        </h2>
        <div className="flex items-center gap-2">
          <Label htmlFor="payout-status">Status</Label>
          <select
            id="payout-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as (typeof STATUSES)[number])}
            className="h-10 rounded-md border border-input bg-surface px-2 text-body-sm"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>
      {rows.isPending ? (
        <p className="text-body-sm text-muted-foreground">Loading…</p>
      ) : rows.isError ? (
        <p role="alert" className="text-body-sm text-muted-foreground">
          {errorMessage(rows.error)}
        </p>
      ) : sorted.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">No payouts to show.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-left text-body-sm">
            <caption className="sr-only">Payout requests, failed first</caption>
            <thead className="text-caption text-muted-foreground">
              <tr>
                {[
                  'Organisation',
                  'Kind',
                  'Amount',
                  'Fee',
                  'GST',
                  'Net',
                  'Status',
                  'Requested',
                  'Paid',
                ].map((h) => (
                  <th key={h} scope="col" className="px-2 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r: AdminPayoutRow) => (
                <tr
                  key={r.id}
                  className={cn(
                    'border-t border-border align-top',
                    r.status === 'failed' && 'bg-danger/5',
                  )}
                >
                  <td className="px-2 py-2">{r.organization_name}</td>
                  <td className="px-2 py-2">{r.kind}</td>
                  <td className="px-2 py-2">{formatMoney(r.amount_minor)}</td>
                  <td className="px-2 py-2">{formatMoney(r.fee_minor)}</td>
                  <td className="px-2 py-2">{formatMoney(r.gst_minor)}</td>
                  <td className="px-2 py-2">{formatMoney(r.net_minor)}</td>
                  <td className="px-2 py-2">
                    <span className={cn('font-medium', r.status === 'failed' && 'text-danger')}>
                      {r.status === 'failed' ? 'Failed' : r.status}
                    </span>
                    {r.error ? (
                      <p className="text-danger max-w-xs text-caption">{r.error}</p>
                    ) : null}
                  </td>
                  <td className="px-2 py-2">{new Date(r.created_at).toLocaleString('en-IN')}</td>
                  <td className="px-2 py-2">
                    {r.paid_at ? new Date(r.paid_at).toLocaleString('en-IN') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
