'use client';

import * as React from 'react';
import { useMutation } from '@tanstack/react-query';
import { errorMessage } from '@/lib/api/errors';
import { REPORT_REASONS, type ReportReason } from '@/lib/api/community-posts';
import { Button } from '@/components/ui/button';
import {
  Modal,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/ui/modal';
import { Textarea } from '@/components/ui/textarea';

/** One dialog for reporting a post OR a comment — the caller supplies the request. */
export function ReportDialog({
  open,
  onOpenChange,
  what,
  submit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  what: 'post' | 'comment' | 'review';
  submit: (reason: ReportReason, description: string) => Promise<{ already_reported: boolean }>;
}) {
  const [reason, setReason] = React.useState<ReportReason | ''>('');
  const [description, setDescription] = React.useState('');
  const [done, setDone] = React.useState<null | 'sent' | 'again'>(null);
  const send = useMutation({
    mutationFn: () => submit(reason as ReportReason, description.trim()),
    onSuccess: (r) => setDone(r.already_reported ? 'again' : 'sent'),
  });

  React.useEffect(() => {
    if (!open) {
      setReason('');
      setDescription('');
      setDone(null);
      send.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only on close
  }, [open]);

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>Report this {what}</ModalTitle>
          <ModalDescription>
            {done
              ? done === 'sent'
                ? 'Thanks. Our moderators will look at it. The content stays up until they decide.'
                : 'You already reported this. It is in the moderators’ queue.'
              : 'Tell us what is wrong. Reports are reviewed by people, not removed automatically.'}
          </ModalDescription>
        </ModalHeader>
        {done ? (
          <ModalFooter>
            <Button onClick={() => onOpenChange(false)}>Close</Button>
          </ModalFooter>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason) send.mutate();
            }}
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-body-sm font-semibold">Reason</legend>
              {REPORT_REASONS.map((r) => (
                <label key={r.value} className="flex items-center gap-2 text-body-sm">
                  <input
                    type="radio"
                    name="reason"
                    value={r.value}
                    checked={reason === r.value}
                    onChange={() => setReason(r.value)}
                    className="size-4 accent-[hsl(var(--primary))]"
                  />
                  {r.label}
                </label>
              ))}
            </fieldset>
            <label className="flex flex-col gap-1 text-body-sm font-semibold">
              Details (optional)
              <Textarea
                rows={3}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            {send.isError ? (
              <p role="alert" className="text-body-sm font-medium text-foreground">
                {errorMessage(send.error)}
              </p>
            ) : null}
            <ModalFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!reason} loading={send.isPending}>
                Send report
              </Button>
            </ModalFooter>
          </form>
        )}
      </ModalContent>
    </Modal>
  );
}
