'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '@/lib/api/errors';
import { fetchGstProfile, fetchInvoices, saveGstProfile, type GstProfile } from '@/lib/api/billing';
import { useActiveOrganization } from '@/lib/organizer/active-organization';
import {
  GST_RATES_BPS,
  INDIAN_STATES,
  billingQuestions,
  bpsLabel,
  formatInr,
} from '@/lib/organizer/wallet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Panel, Skeleton } from '@/components/organizer/primitives';

export function BillingPage() {
  const { organization, organizations, ready, needsChoice, hasNone, choose } =
    useActiveOrganization();
  const orgId = organization?.id;
  const profile = useQuery({
    queryKey: ['organizer', 'billing', orgId],
    queryFn: () => fetchGstProfile(orgId!),
    enabled: Boolean(orgId),
  });
  if (!ready) return <Skeleton className="h-64 w-full" />;
  if (hasNone)
    return (
      <Panel title="Billing & GST">
        <p className="p-card text-body-sm text-muted-foreground">Create an organisation first.</p>
      </Panel>
    );
  if (needsChoice || !organization)
    return (
      <Panel title="Billing & GST">
        <div className="flex flex-col gap-2 p-card">
          <p className="text-body-sm text-muted-foreground">Choose an organisation.</p>
          {organizations.map((o) => (
            <Button
              key={o.id}
              variant="outline"
              className="justify-start"
              onClick={() => choose(o)}
            >
              {o.name}
            </Button>
          ))}
        </div>
      </Panel>
    );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-block px-4 sm:px-0">
      <header className="flex flex-col gap-1">
        <h1 className="text-h3 md:text-h2">Billing &amp; GST</h1>
        <p className="max-w-prose text-body text-muted-foreground">
          GST settings for {organization.name}.
        </p>
      </header>
      {profile.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : profile.isError ? (
        <p role="alert" className="text-body-sm text-muted-foreground">
          {errorMessage(profile.error)}
        </p>
      ) : (
        <GstForm orgId={organization.id} initial={profile.data} />
      )}
      <Invoices orgId={organization.id} />
    </div>
  );
}

function YesNo({
  legend,
  name,
  value,
  onChange,
  help,
}: {
  legend: string;
  name: string;
  value: boolean;
  onChange: (v: boolean) => void;
  help?: string;
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-body-sm font-medium">{legend}</legend>
      {help ? <p className="text-caption text-muted-foreground">{help}</p> : null}
      <div className="flex gap-4 pt-1">
        {[true, false].map((v) => (
          <label key={String(v)} className="flex items-center gap-2 text-body-sm">
            <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
            {v ? 'Yes' : 'No'}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function GstForm({ orgId, initial }: { orgId: string; initial: GstProfile }) {
  const client = useQueryClient();
  const [p, setP] = React.useState<GstProfile>(initial);
  const [saved, setSaved] = React.useState(false);
  const up = <K extends keyof GstProfile>(k: K, v: GstProfile[K]) => {
    setSaved(false);
    setP((s) => ({ ...s, [k]: v }));
  };
  const q = billingQuestions(p);
  const save = useMutation({
    mutationFn: () => saveGstProfile(orgId, p),
    onSuccess: (row) => {
      setSaved(true);
      setP(row);
      client.invalidateQueries({ queryKey: ['organizer', 'billing', orgId] });
    },
  });
  return (
    <Panel title="GST registration">
      <form
        className="flex flex-col gap-stack p-card"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <label className="flex items-center gap-2 text-body-sm font-medium">
          <input
            type="checkbox"
            checked={p.has_gst}
            onChange={(e) => up('has_gst', e.target.checked)}
          />
          I have a GST registration
        </label>
        {q.details ? (
          <>
            <fieldset className="flex flex-col gap-stack">
              <legend className="mb-1 text-body-sm font-medium">Registered GST details</legend>
              <Row id="g-gstin" label="GSTIN">
                <Input
                  id="g-gstin"
                  value={p.gstin}
                  onChange={(e) => up('gstin', e.target.value.toUpperCase())}
                  autoComplete="off"
                />
              </Row>
              <Row id="g-name" label="Legal name">
                <Input
                  id="g-name"
                  value={p.legal_name}
                  onChange={(e) => up('legal_name', e.target.value)}
                  autoComplete="organization"
                />
              </Row>
              <Row id="g-addr" label="Registered address">
                <Input
                  id="g-addr"
                  value={p.address}
                  onChange={(e) => up('address', e.target.value)}
                  autoComplete="street-address"
                />
              </Row>
              <Row id="g-state" label="State">
                <select
                  id="g-state"
                  value={p.state}
                  onChange={(e) => up('state', e.target.value)}
                  className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body-sm"
                >
                  <option value="">Choose a state or union territory</option>
                  {INDIAN_STATES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Row>
            </fieldset>
            <YesNo
              legend="Generate and email GST invoices to customers?"
              name="generate_invoices"
              value={p.generate_invoices}
              onChange={(v) => up('generate_invoices', v)}
              help="Invoices are issued in your name with your GSTIN. The Curatix booking fee appears as a separate line."
            />
            <YesNo
              legend="Is GST included in your ticket prices?"
              name="gst_included"
              value={p.gst_included}
              onChange={(v) =>
                setP((s) => ({
                  ...s,
                  gst_included: v,
                  add_gst_on_top: v ? false : s.add_gst_on_top,
                }))
              }
            />
            {q.onTop ? (
              <>
                <YesNo
                  legend="Add GST on top of the ticket price at checkout?"
                  name="add_gst_on_top"
                  value={p.add_gst_on_top}
                  onChange={(v) => up('add_gst_on_top', v)}
                  help="The customer sees GST as its own line, and the Curatix booking fee is calculated on ticket plus GST."
                />
                {p.add_gst_on_top ? (
                  <Row id="g-rate" label="GST rate">
                    <select
                      id="g-rate"
                      value={p.gst_rate_bps}
                      onChange={(e) => up('gst_rate_bps', Number(e.target.value))}
                      className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body-sm"
                    >
                      {GST_RATES_BPS.map((r) => (
                        <option key={r} value={r}>
                          {bpsLabel(r)}
                        </option>
                      ))}
                    </select>
                  </Row>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
        {save.isError ? (
          <p role="alert" className="text-body-sm text-muted-foreground">
            {errorMessage(save.error)}
          </p>
        ) : null}
        {saved ? (
          <p role="status" className="text-body-sm text-muted-foreground">
            Saved.
          </p>
        ) : null}
        <Button type="submit" className="w-fit" loading={save.isPending}>
          Save
        </Button>
      </form>
    </Panel>
  );
}

function Row({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Invoices({ orgId }: { orgId: string }) {
  const inv = useQuery({
    queryKey: ['organizer', 'invoices', orgId],
    queryFn: () => fetchInvoices(orgId),
  });
  const rows = inv.data?.data ?? [];
  if (rows.length === 0) return null;
  return (
    <Panel title="Recent invoices">
      <div
        tabIndex={0}
        role="region"
        aria-label="Recent invoices, scrollable"
        className="overflow-x-auto"
      >
        <table className="w-full min-w-[32rem] text-left text-body-sm">
          <thead className="text-caption text-muted-foreground">
            <tr>
              <th scope="col" className="px-card py-2 font-medium">
                Invoice
              </th>
              <th scope="col" className="px-2 py-2 font-medium">
                Date
              </th>
              <th scope="col" className="px-2 py-2 text-right font-medium">
                Taxable
              </th>
              <th scope="col" className="px-2 py-2 text-right font-medium">
                GST
              </th>
              <th scope="col" className="px-2 py-2 text-right font-medium">
                Curatix fee
              </th>
              <th scope="col" className="px-card py-2 text-right font-medium">
                Total
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-card py-2">{r.number}</td>
                <td className="px-2 py-2">{new Date(r.issued_at).toLocaleDateString('en-IN')}</td>
                <td className="px-2 py-2 text-right">{formatInr(r.taxable_minor)}</td>
                <td className="px-2 py-2 text-right">
                  {formatInr(r.gst_minor)}{' '}
                  <span className="text-muted-foreground">({bpsLabel(r.gst_rate_bps)})</span>
                </td>
                <td className="px-2 py-2 text-right">{formatInr(r.platform_fee_minor)}</td>
                <td className="px-card py-2 text-right">{formatInr(r.total_minor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
