'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '@/lib/api/errors';
import {
  BUSINESS_TYPES,
  fetchWallet,
  quotePayout,
  refreshKyc,
  requestPayout,
  submitKyc,
  type KycInput,
  type Wallet,
} from '@/lib/api/wallet';
import { useActiveOrganization } from '@/lib/organizer/active-organization';
import { bpsLabel, checkPayoutAmount, formatInr } from '@/lib/organizer/wallet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Panel, Skeleton, StatusPill } from '@/components/organizer/primitives';

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function WalletPage() {
  const { organization, organizations, ready, needsChoice, hasNone, choose } =
    useActiveOrganization();
  const orgId = organization?.id;
  const wallet = useQuery({
    queryKey: ['organizer', 'wallet', orgId],
    queryFn: () => fetchWallet(orgId!),
    enabled: Boolean(orgId),
  });

  if (!ready) return <Skeleton className="h-64 w-full" />;
  if (hasNone)
    return (
      <Panel title="Wallet">
        <p className="p-card text-body-sm text-muted-foreground">
          Create an organisation first. A wallet belongs to the organisation that sells the tickets.
        </p>
      </Panel>
    );
  if (needsChoice || !organization)
    return (
      <Panel title="Wallet">
        <div className="flex flex-col gap-2 p-card">
          <p className="text-body-sm text-muted-foreground">Choose whose wallet you are viewing.</p>
          {organizations.map((o) => (
            <Button key={o.id} variant="outline" className="justify-start" onClick={() => choose(o)}>
              {o.name}
            </Button>
          ))}
        </div>
      </Panel>
    );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-block px-4 sm:px-0">
      <header className="flex flex-col gap-1">
        <h1 className="text-h3 md:text-h2">Wallet</h1>
        <p className="max-w-prose text-body text-muted-foreground">
          Ticket sales for {organization.name}, and how they reach your bank account.
        </p>
      </header>
      {wallet.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : wallet.isError ? (
        <p role="alert" className="text-body-sm text-muted-foreground">
          {errorMessage(wallet.error)}
        </p>
      ) : (
        <WalletBody orgId={organization.id} wallet={wallet.data} />
      )}
    </div>
  );
}

function WalletBody({ orgId, wallet }: { orgId: string; wallet: Wallet }) {
  const account = wallet.account;
  if (!account || account.status === 'rejected')
    return <KycForm orgId={orgId} rejection={account?.rejection_reason ?? null} />;
  if (account.status === 'pending') return <KycPending orgId={orgId} wallet={wallet} />;
  return (
    <>
      <Balances wallet={wallet} />
      <PayoutForm orgId={orgId} wallet={wallet} />
      <PayoutHistory wallet={wallet} />
      <Ledger wallet={wallet} />
    </>
  );
}

function AccountSummary({ wallet }: { wallet: Wallet }) {
  const a = wallet.account!;
  return (
    <p className="text-caption text-muted-foreground">
      {a.account_holder} · account ending {a.account_last4} · {a.ifsc} · PAN ending {a.pan_last4}
    </p>
  );
}

function KycPending({ orgId, wallet }: { orgId: string; wallet: Wallet }) {
  const client = useQueryClient();
  const refresh = useMutation({
    mutationFn: () => refreshKyc(orgId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['organizer', 'wallet', orgId] }),
  });
  return (
    <Panel title="Bank details under review" actions={<StatusPill tone="warning">Pending</StatusPill>}>
      <div className="flex flex-col gap-stack p-card">
        <p className="text-body-sm text-muted-foreground">
          Cashfree, our payment partner, is verifying your details. This usually takes a short while.
        </p>
        <AccountSummary wallet={wallet} />
        {refresh.isError ? (
          <p role="alert" className="text-body-sm text-muted-foreground">
            {errorMessage(refresh.error)}
          </p>
        ) : null}
        <Button className="w-fit" variant="outline" loading={refresh.isPending} onClick={() => refresh.mutate()}>
          Check status
        </Button>
      </div>
    </Panel>
  );
}

function KycForm({ orgId, rejection }: { orgId: string; rejection: string | null }) {
  const client = useQueryClient();
  const [f, setF] = React.useState<KycInput>({
    account_holder: '',
    account_number: '',
    account_number_confirm: '',
    ifsc: '',
    pan: '',
    business_type: BUSINESS_TYPES[0],
    gstin: '',
    phone: '',
  });
  const set = (k: keyof KycInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => submitKyc(orgId, f),
    onSuccess: () => client.invalidateQueries({ queryKey: ['organizer', 'wallet', orgId] }),
  });
  const mismatch = f.account_number_confirm !== '' && f.account_number !== f.account_number_confirm;
  return (
    <Panel title={rejection !== null ? 'Resubmit your bank details' : 'Add your bank details'}>
      <form
        className="flex flex-col gap-stack p-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!mismatch) save.mutate();
        }}
      >
        {rejection !== null ? (
          <p role="alert" className="text-body-sm text-muted-foreground">
            Your last submission was rejected{rejection ? `: ${rejection}` : '.'} Please correct it
            and send it again.
          </p>
        ) : null}
        <p className="text-body-sm text-muted-foreground">
          Your details go to Cashfree, our payment partner, which verifies them and pays straight to
          your bank. Curatix never holds your money. Once saved, we only show them masked.
        </p>
        <div className="grid grid-cols-1 gap-stack sm:grid-cols-2">
          <Field id="k-holder" label="Account holder name">
            <Input id="k-holder" required value={f.account_holder} onChange={set('account_holder')} autoComplete="off" />
          </Field>
          <Field id="k-type" label="Business type">
            <select
              id="k-type"
              value={f.business_type}
              onChange={set('business_type')}
              className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body-sm"
            >
              {BUSINESS_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field id="k-acc" label="Account number">
            <Input id="k-acc" required inputMode="numeric" value={f.account_number} onChange={set('account_number')} autoComplete="off" />
          </Field>
          <Field id="k-acc2" label="Confirm account number">
            <Input id="k-acc2" required inputMode="numeric" value={f.account_number_confirm} onChange={set('account_number_confirm')} autoComplete="off" aria-invalid={mismatch} />
            {mismatch ? (
              <span role="alert" className="text-caption text-muted-foreground">
                The account numbers do not match.
              </span>
            ) : null}
          </Field>
          <Field id="k-ifsc" label="IFSC code">
            <Input id="k-ifsc" required value={f.ifsc} onChange={set('ifsc')} autoCapitalize="characters" autoComplete="off" />
          </Field>
          <Field id="k-pan" label="PAN">
            <Input id="k-pan" required value={f.pan} onChange={set('pan')} autoCapitalize="characters" autoComplete="off" />
          </Field>
          <Field id="k-gstin" label="GSTIN (optional)">
            <Input id="k-gstin" value={f.gstin} onChange={set('gstin')} autoComplete="off" />
          </Field>
          <Field id="k-phone" label="Mobile number">
            {/* Cashfree needs a 10-digit mobile for the payout account. Blank
                falls back to the number on the Curatix account, if it has one;
                the server says so plainly when neither exists. */}
            <Input
              id="k-phone"
              type="tel"
              value={f.phone}
              onChange={set('phone')}
              autoComplete="tel"
              placeholder="Leave blank to use your account's number"
            />
          </Field>
        </div>
        {save.isError ? (
          <p role="alert" className="text-body-sm text-muted-foreground">
            {errorMessage(save.error)}
          </p>
        ) : null}
        <Button type="submit" className="w-fit" loading={save.isPending}>
          Submit for verification
        </Button>
      </form>
    </Panel>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Balances({ wallet }: { wallet: Wallet }) {
  const b = wallet.balances;
  const negative = b.withdrawable < 0;
  const paidOut = wallet.payouts
    .filter((p) => p.status === 'paid')
    .reduce((sum, p) => sum + p.amount_minor, 0);
  return (
    <section aria-label="Balances" className="flex flex-col gap-stack">
      <div className="grid grid-cols-1 gap-stack sm:grid-cols-3">
        <Tile label="Withdrawable" value={formatInr(b.withdrawable)} danger={negative} />
        <Tile label="Pending until event ends" value={formatInr(b.pending)} />
        {paidOut > 0 ? <Tile label="Paid out" value={formatInr(paidOut)} /> : null}
      </div>
      {negative ? (
        <p role="alert" className="text-body-sm text-muted-foreground">
          Your balance is negative because refunds after a payout are deducted from future sales. It
          will clear as new tickets sell.
        </p>
      ) : null}
      <AccountSummary wallet={wallet} />
    </section>
  );
}

function Tile({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-card shadow-sm">
      <p className="text-caption text-muted-foreground">{label}</p>
      <p className={`text-h3 font-semibold ${danger ? 'text-destructive' : 'text-foreground'}`}>{value}</p>
    </div>
  );
}

function PayoutForm({ orgId, wallet }: { orgId: string; wallet: Wallet }) {
  const client = useQueryClient();
  const { settings, balances } = wallet;
  const [kind, setKind] = React.useState<'general' | 'instant'>('general');
  const [text, setText] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(text), 400);
    return () => clearTimeout(t);
  }, [text]);
  const check = checkPayoutAmount(debounced, balances.withdrawable, settings.min_payout_minor);
  const immediate = checkPayoutAmount(text, balances.withdrawable, settings.min_payout_minor);
  const quote = useQuery({
    queryKey: ['organizer', 'wallet-quote', orgId, kind, check.ok ? check.minor : 0],
    queryFn: () => quotePayout(orgId, check.ok ? check.minor : 0, kind),
    enabled: check.ok,
    retry: false,
  });
  const confirm = useMutation({
    mutationFn: () => requestPayout(orgId, immediate.ok ? immediate.minor : 0, kind),
    onSuccess: () => {
      setText('');
      setDebounced('');
      client.invalidateQueries({ queryKey: ['organizer', 'wallet', orgId] });
    },
  });
  const q = quote.data;
  return (
    <Panel title="Withdraw">
      <form
        className="flex flex-col gap-stack p-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (immediate.ok && q) confirm.mutate();
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body-sm font-medium">Speed</legend>
          <label className="flex items-start gap-2 text-body-sm">
            <input type="radio" name="kind" checked={kind === 'general'} onChange={() => setKind('general')} className="mt-1" />
            <span>
              General, free <span className="text-muted-foreground">(next working day)</span>
            </span>
          </label>
          {settings.instant_enabled ? (
            <label className="flex items-start gap-2 text-body-sm">
              <input type="radio" name="kind" checked={kind === 'instant'} onChange={() => setKind('instant')} className="mt-1" />
              <span>
                Instant{' '}
                <span className="text-muted-foreground">
                  ({bpsLabel(settings.instant_fee_bps)} fee + {bpsLabel(settings.gst_bps)} GST on the fee)
                </span>
              </span>
            </label>
          ) : null}
        </fieldset>
        <Field id="p-amount" label={`Amount in rupees (minimum ${formatInr(settings.min_payout_minor)})`}>
          <Input id="p-amount" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        </Field>
        {!immediate.ok && immediate.reason ? (
          <p role="alert" className="text-body-sm text-muted-foreground">
            {immediate.reason}
          </p>
        ) : null}
        {check.ok && quote.isError ? (
          <p role="alert" className="text-body-sm text-muted-foreground">
            {errorMessage(quote.error)}
          </p>
        ) : null}
        {q && immediate.ok ? (
          <dl className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-3 text-body-sm">
            <dt>Amount</dt>
            <dd className="text-right">{formatInr(q.amount_minor)}</dd>
            <dt>Fee</dt>
            <dd className="text-right">{formatInr(q.fee_minor)}</dd>
            <dt>GST on fee</dt>
            <dd className="text-right">{formatInr(q.gst_minor)}</dd>
            <dt className="font-semibold">You receive</dt>
            <dd className="text-right font-semibold">{formatInr(q.net_minor)}</dd>
          </dl>
        ) : null}
        {confirm.isError ? (
          <p role="alert" className="text-body-sm text-muted-foreground">
            {errorMessage(confirm.error)}
          </p>
        ) : null}
        <Button type="submit" className="w-fit" loading={confirm.isPending} disabled={!immediate.ok || !q || quote.isFetching}>
          Confirm withdrawal
        </Button>
      </form>
    </Panel>
  );
}

const PAYOUT_TONE = { scheduled: 'info', processing: 'warning', paid: 'success', failed: 'danger' } as const;

function PayoutHistory({ wallet }: { wallet: Wallet }) {
  if (wallet.payouts.length === 0) return null;
  return (
    <Panel title="Payouts">
      <ul className="flex flex-col divide-y divide-border px-card">
        {wallet.payouts.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span className="min-w-0 text-body-sm">
              {formatInr(p.net_minor)} <span className="text-muted-foreground">· {p.kind} · {when(p.created_at)}</span>
              {p.error ? <span className="block text-caption text-destructive">{p.error}</span> : null}
            </span>
            <StatusPill tone={PAYOUT_TONE[p.status as keyof typeof PAYOUT_TONE] ?? 'neutral'}>{p.status}</StatusPill>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Ledger({ wallet }: { wallet: Wallet }) {
  if (wallet.entries.length === 0) return null;
  return (
    <Panel title="Ledger">
      <ul className="flex flex-col divide-y divide-border px-card">
        {wallet.entries.map((e) => (
          <li key={e.id} className="flex items-start justify-between gap-3 py-3">
            <span className="min-w-0 text-body-sm">
              <span className="capitalize">{e.kind.replace(/_/g, ' ')}</span>
              {e.event_title ? ` · ${e.event_title}` : ''}
              {e.description ? <span className="block text-caption text-muted-foreground">{e.description}</span> : null}
              <span className="block text-caption text-muted-foreground">Available {when(e.available_at)}</span>
            </span>
            <span className={`shrink-0 text-body-sm font-medium ${e.amount_minor < 0 ? 'text-destructive' : 'text-foreground'}`}>
              {e.amount_minor > 0 ? '+' : ''}
              {formatInr(e.amount_minor)}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
