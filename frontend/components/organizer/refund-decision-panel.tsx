'use client';

import * as React from 'react';
import { useMutation } from '@tanstack/react-query';
import { decideRefundRequest, type RefundRequest } from '@/lib/api/refund-requests';
import { formatMoney } from '@/lib/discovery/format';
import {
  refundAmountFor,
  rupeesToMinor,
  type RefundBasis,
  type RefundMode,
} from '@/lib/organizer/refund-amounts';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio';
import { cn } from '@/lib/utils/cn';

/**
 * ── APPROVING A REFUND: HOW MUCH GOES BACK ────────────────────────────────
 *
 * A small panel that slides in from the right when an organiser presses
 * Approve. Three choices, each with the exact amount it returns beside it, and
 * a line at the bottom saying what the customer will receive — so the number is
 * read BEFORE the press, not discovered in the confirmation email.
 *
 *   Full refund          everything paid, less any donation
 *   Ticket price only    the platform fee is kept (no separate gateway fee is
 *                        charged to the customer on this platform)
 *   Partial refund       full, less an amount the organiser keeps
 *
 * The amounts here are a display mirror (`lib/organizer/refund-amounts.ts`).
 * The server recomputes from the booking when the approval lands and refuses a
 * choice that leaves nothing to refund.
 */
const OPTIONS: { mode: RefundMode; title: string; hint: string }[] = [
  {
    mode: 'full',
    title: 'Full refund',
    hint: 'Everything the customer paid for the tickets, fee included.',
  },
  {
    mode: 'tickets',
    title: 'Ticket price only',
    hint: 'Without the platform fee. You keep the fee and the customer gets the ticket price.',
  },
  {
    mode: 'partial',
    title: 'Partial refund',
    hint: 'Enter the amount you want to keep. It is taken off the full refund.',
  },
];

export function RefundDecisionPanel({
  request,
  open,
  onOpenChange,
  onDecided,
  onConflict,
}: {
  request: RefundRequest;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDecided: () => void;
  onConflict: () => void;
}) {
  const [mode, setMode] = React.useState<RefundMode>('full');
  const [kept, setKept] = React.useState('');
  const [note, setNote] = React.useState('');

  const basis: RefundBasis = {
    totalMinor: request.booking_total_minor,
    platformFeeMinor: request.booking_platform_fee_minor ?? 0,
    donationMinor: request.booking_donation_minor ?? 0,
  };
  const keptMinor = mode === 'partial' ? rupeesToMinor(kept) : 0;
  const amount = keptMinor === null ? null : refundAmountFor(mode, basis, keptMinor);
  const valid = amount !== null && amount > 0;

  const mutation = useMutation({
    mutationFn: () =>
      decideRefundRequest(request.id, true, note, {
        mode,
        deductionMinor: mode === 'partial' ? (keptMinor ?? 0) : 0,
      }),
    onSuccess: () => {
      onOpenChange(false);
      onDecided();
    },
    onError: (error: unknown) => {
      if ((error as { code?: string })?.code === 'refund_request_already_decided') {
        onOpenChange(false);
        onConflict();
      }
    },
  });

  const error = mutation.error as { code?: string; message?: string } | null;
  const showError = error && error.code !== 'refund_request_already_decided';

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent side="right" bare className="max-w-sm">
        <div className="flex h-full flex-col">
          <div className="flex flex-col gap-1 border-b border-border px-5 py-4 pr-12">
            <DrawerTitle>Approve refund</DrawerTitle>
            <DrawerDescription>
              {request.requested_by_name || request.requested_by_email} ·{' '}
              <span className="tabular-nums">{formatMoney(request.booking_total_minor)}</span> paid
            </DrawerDescription>
          </div>

          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <RadioGroup
              value={mode}
              onValueChange={(value) => setMode(value as RefundMode)}
              aria-label="How much to refund"
            >
              {OPTIONS.map((option) => {
                const optionAmount =
                  option.mode === 'partial' ? null : refundAmountFor(option.mode, basis);
                const id = `refund-mode-${option.mode}`;
                return (
                  <label
                    key={option.mode}
                    htmlFor={id}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors duration-fast',
                      mode === option.mode
                        ? 'border-primary bg-sunken'
                        : 'border-border hover:bg-muted',
                    )}
                  >
                    <RadioGroupItem id={id} value={option.mode} className="mt-0.5" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-body-sm font-semibold text-foreground">
                          {option.title}
                        </span>
                        {optionAmount !== null ? (
                          <span className="text-body-sm tabular-nums text-foreground">
                            {formatMoney(optionAmount)}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-caption text-muted-foreground">{option.hint}</span>
                    </span>
                  </label>
                );
              })}
            </RadioGroup>

            {mode === 'partial' ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="refund-kept" className="text-label text-foreground">
                  Amount to keep (₹)
                </label>
                <Input
                  id="refund-kept"
                  inputMode="decimal"
                  placeholder="0"
                  value={kept}
                  onChange={(event) => setKept(event.target.value)}
                  aria-invalid={keptMinor === null || (kept !== '' && !valid)}
                />
                {keptMinor === null ? (
                  <p className="text-caption text-muted-foreground">
                    Enter a plain amount, like 250.
                  </p>
                ) : kept !== '' && !valid ? (
                  <p className="text-caption text-muted-foreground">
                    Keep less than the full refund of{' '}
                    {formatMoney(refundAmountFor('full', basis) ?? 0)}.
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="refund-note" className="text-label text-foreground">
                Note to the customer (optional)
              </label>
              <Input
                id="refund-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={300}
              />
            </div>

            <p className="text-caption text-muted-foreground">
              Approving voids their tickets. The refund goes back to the original payment method.
            </p>
            {showError ? (
              <p className="text-body-sm font-medium text-foreground">
                {error?.message ?? 'That did not go through. Try again.'}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 border-t border-border px-5 py-4">
            <p className="flex items-baseline justify-between text-body-sm">
              <span className="text-muted-foreground">Customer receives</span>
              <span className="text-body font-semibold tabular-nums text-foreground">
                {valid ? formatMoney(amount) : '—'}
              </span>
            </p>
            <div className="flex gap-2">
              <Button
                className="flex-1"
                disabled={!valid}
                loading={mutation.isPending}
                onClick={() => mutation.mutate()}
              >
                Approve refund
              </Button>
              <DrawerClose asChild>
                <Button variant="outline">Cancel</Button>
              </DrawerClose>
            </div>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
