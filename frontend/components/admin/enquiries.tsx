'use client';

import * as React from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Mail, Music4, Phone, Plus, X } from 'lucide-react';
import {
  addEnquiryContact,
  decideEnquiry,
  fetchAdminEnquiries,
  type AdminEnquiry,
  type ContactChannel,
  type ContactedParty,
  type EnquiryStatus,
} from '@/lib/api/admin';
import { fetchPerformers, type PerformerCard } from '@/lib/api/performers';
import { cursorFromNextLink } from '@/lib/api/events';
import { errorMessage } from '@/lib/api/errors';
import { formatMoney } from '@/lib/discovery/format';
import { useDebouncedValue } from '@/lib/utils/use-debounced-value';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, Skeleton, StatusPill } from '@/components/organizer/primitives';
import { TableToolbar } from '@/components/organizer/data-table';
import { SearchField } from '@/components/organizer/filters';
import { cn } from '@/lib/utils/cn';

/**
 * The hire desk.
 *
 * ── THIS IS THE WHOLE MECHANISM, NOT A DASHBOARD OF ONE ───────────────────
 *
 * Nothing is matched, nothing is quoted, no performer is notified. Somebody
 * describes what they need and it lands here; if an operator does not read it
 * and pick up the phone, the customer hears nothing. That is why this screen
 * leads with the CONTACT DETAILS rather than the requirement, and why the
 * primary action on every new row is a `tel:` link.
 *
 * ── IT IS A CARD LIST, NOT THE TABLE ENGINE ───────────────────────────────
 *
 * Every other console list is a data table, and this deliberately is not. A
 * table is for comparing rows; this is a queue you work one at a time, and the
 * useful unit is one enquiry with its notes, its budget and a phone number big
 * enough to tap. A row of truncated cells with the notes behind a column
 * chooser would bury the only part anybody reads.
 *
 * ── `new` IS THE DEFAULT VIEW ─────────────────────────────────────────────
 *
 * It is the only state that means somebody is waiting on us. The tabs are
 * ordered by that: what needs doing, what is in hand, then the record.
 */

const TABS: readonly { value: EnquiryStatus | ''; label: string; blurb: string }[] = [
  { value: 'new', label: 'New', blurb: 'Nobody has looked at these yet.' },
  {
    value: 'in_progress',
    label: 'Being handled',
    blurb: 'Somebody has picked these up — check the note before you call.',
  },
  { value: 'closed_won', label: 'Booked', blurb: 'Closed, and we got the work.' },
  { value: 'closed_lost', label: 'Not booked', blurb: 'Closed without a booking.' },
  { value: '', label: 'Everything', blurb: 'Every enquiry ever sent, oldest first.' },
];

const TONE: Record<EnquiryStatus, 'info' | 'warning' | 'success' | 'neutral' | 'danger'> = {
  new: 'warning',
  in_progress: 'info',
  closed_won: 'success',
  closed_lost: 'neutral',
  cancelled: 'danger',
};

export function EnquiryDesk() {
  const client = useQueryClient();
  const [tab, setTab] = React.useState<EnquiryStatus | ''>('new');
  const [term, setTerm] = React.useState('');
  const search = useDebouncedValue(term.trim(), 250);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const query = useInfiniteQuery({
    queryKey: ['admin', 'enquiries', { tab, search }],
    queryFn: ({ pageParam }) =>
      fetchAdminEnquiries({
        status: tab || undefined,
        q: search || undefined,
        cursor: pageParam ?? undefined,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => cursorFromNextLink(last.meta.next),
    // Never served stale: two operators working the same queue must not both
    // see a row as `new` after one of them picked it up.
    staleTime: 0,
  });

  const rows = React.useMemo(
    () => query.data?.pages.flatMap((page) => page.data) ?? [],
    [query.data],
  );
  const active = TABS.find((entry) => entry.value === tab) ?? TABS[0]!;

  const save = async (
    row: AdminEnquiry,
    input: Parameters<typeof decideEnquiry>[1],
  ): Promise<boolean> => {
    setBusyId(row.id);
    setError(null);
    try {
      await decideEnquiry(row.id, input);
      void client.invalidateQueries({ queryKey: ['admin', 'enquiries'] });
      return true;
    } catch (thrown) {
      // The server's own message names the refusal ("the customer withdrew
      // this enquiry"), which is more use than anything written here.
      setError(errorMessage(thrown));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-stack-lg">
      <header className="flex flex-col gap-1">
        <h1 className="text-h3">Hire enquiries</h1>
        <p className="max-w-prose text-body-sm text-muted-foreground">
          Requests go only to this team. Contact the customer, suggest bands, or speak to the band they
          named, and log each contact below.
        </p>
      </header>

      <div role="tablist" aria-label="Enquiry status" className="flex flex-wrap gap-1.5">
        {TABS.map((entry) => (
          <button
            key={entry.value || 'all'}
            role="tab"
            type="button"
            aria-selected={tab === entry.value}
            onClick={() => setTab(entry.value)}
            className={cn(
              'inline-flex h-control items-center rounded-full border px-4 text-body-sm font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === entry.value
                ? 'border-transparent bg-nav-active text-nav-active-foreground hover:bg-nav-active-hover'
                : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <TableToolbar>
        <SearchField
          value={term}
          onChange={setTerm}
          placeholder="City, name, phone or anything in the notes"
          label="Search enquiries"
        />
      </TableToolbar>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-body-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {query.isError ? (
        <ErrorState message="Could not load the enquiries." onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-44 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Music4}
          title={search ? 'Nothing matches that' : `No ${active.label.toLowerCase()} enquiries`}
          body={
            search
              ? 'Try a different city, name or phrase.'
              : `${active.blurb} They arrive here the moment somebody sends one.`
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <EnquiryCard
              key={row.id}
              row={row}
              busy={busyId === row.id}
              onSave={(input) => save(row, input)}
            />
          ))}
        </ul>
      )}

      {query.hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => void query.fetchNextPage()}
          loading={query.isFetchingNextPage}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}

const CHANNELS: { value: ContactChannel; label: string }[] = [
  { value: 'phone', label: 'Phone call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'meeting', label: 'Meeting' },
];

const STATUS_OPTIONS: { value: EnquiryStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'in_progress', label: 'Being handled' },
  { value: 'closed_won', label: 'Booked' },
  { value: 'closed_lost', label: 'Not booked' },
];

type Suggestion = { performer_id?: string; name: string };

const FIELD =
  'w-full rounded-md border border-input bg-surface px-3 py-2 text-body-sm text-foreground shadow-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring';

function EnquiryCard({
  row,
  busy,
  onSave,
}: {
  row: AdminEnquiry;
  busy: boolean;
  onSave: (input: Parameters<typeof decideEnquiry>[1]) => Promise<boolean>;
}) {
  const [note, setNote] = React.useState(row.admin_note);
  const [message, setMessage] = React.useState(row.customer_message ?? '');
  const [status, setStatus] = React.useState<EnquiryStatus>(row.status);
  const [bands, setBands] = React.useState<Suggestion[]>(
    (row.suggested_bands ?? []).map((band) => ({
      performer_id: band.performer_id || undefined,
      name: band.name,
    })),
  );
  const [saved, setSaved] = React.useState(false);
  const withdrawn = row.status === 'cancelled';

  return (
    <li className="flex flex-col gap-stack-lg rounded-xl border border-border bg-surface p-card shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-body font-semibold">
            {row.performer_type_display} in {row.city}
          </p>
          <p className="text-caption text-muted-foreground">
            {row.occasion_display} ·{' '}
            {new Date(row.event_date).toLocaleDateString('en-IN', {
              weekday: 'short',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
            {row.guests ? ` · ${row.guests.toLocaleString('en-IN')} guests` : ''}
          </p>
        </div>
        <StatusPill tone={TONE[row.status]}>{row.status_display}</StatusPill>
      </div>

      {row.preferred_band ? (
        <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-secondary p-3">
          <Music4 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0">
            <p className="text-caption uppercase tracking-wide text-muted-foreground">
              Customer asked for
            </p>
            <p className="break-words text-body font-semibold">{row.preferred_band}</p>
          </div>
        </div>
      ) : null}

      {/* The contact block, first and largest. An operator reading this on a
          phone needs the number before they need the budget, and a `tel:` is
          the primary action on every new row. */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sunken p-3">
        <span className="min-w-0 flex-1 truncate text-body-sm font-medium">
          {row.contact_name || row.customer_email}
        </span>
        {row.contact_phone ? (
          <Button variant="outline" size="sm" asChild>
            <a href={`tel:${row.contact_phone.replace(/\s+/g, '')}`}>
              <Phone className="size-3.5" aria-hidden />
              {row.contact_phone}
            </a>
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" asChild>
          <a href={`mailto:${row.contact_email || row.customer_email}`}>
            <Mail className="size-3.5" aria-hidden />
            Email
          </a>
        </Button>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-caption sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Budget</dt>
          <dd className="tabular-nums text-foreground">
            {formatMoney(row.budget_min_minor)} – {formatMoney(row.budget_max_minor)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Sent</dt>
          <dd className="tabular-nums text-foreground">
            {new Date(row.created_at).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
            })}
          </dd>
        </div>
        {row.handled_by_email ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Handled by</dt>
            <dd className="truncate text-foreground">{row.handled_by_email}</dd>
          </div>
        ) : null}
      </dl>

      {row.notes ? (
        <p className="whitespace-pre-line rounded-lg bg-muted p-3 text-body-sm text-foreground">
          {row.notes}
        </p>
      ) : null}

      {withdrawn ? (
        // No controls at all. The customer took their request back, and the
        // server refuses every move — a row of buttons that can only 409 is
        // worse than none.
        <p className="text-caption text-muted-foreground">
          The customer withdrew this. Nothing more to do.
        </p>
      ) : (
        <form
          className="flex flex-col gap-stack-lg border-t border-border pt-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setSaved(false);
            const ok = await onSave({
              status,
              admin_note: note,
              customer_message: message,
              suggested_bands: bands.map((band) =>
                band.performer_id
                  ? { performer_id: band.performer_id, name: band.name }
                  : { name: band.name },
              ),
            });
            setSaved(ok);
          }}
        >
          <BandEditor id={row.id} bands={bands} onChange={setBands} />

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`message-${row.id}`} className="text-caption font-medium">
              Message to customer
            </label>
            <textarea
              id={`message-${row.id}`}
              value={message}
              rows={3}
              maxLength={2000}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Hi Asha, we have spoken to the band and they are free on your date."
              aria-describedby={`message-hint-${row.id}`}
              className={FIELD}
            />
            <p id={`message-hint-${row.id}`} className="text-caption text-muted-foreground">
              Shown to the customer on their request and sent with the status update by email and
              WhatsApp. Leave it as it is to keep the last message.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`note-${row.id}`} className="text-caption font-medium">
              Note for the next operator
            </label>
            <textarea
              id={`note-${row.id}`}
              value={note}
              rows={2}
              maxLength={2000}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Called twice, no answer. Trying again Thursday."
              aria-describedby={`note-hint-${row.id}`}
              className={FIELD}
            />
            {/* Said plainly, because the alternative is somebody writing a
                judgement they assume is private and it not being. */}
            <p id={`note-hint-${row.id}`} className="text-caption text-muted-foreground">
              Internal. The customer never sees this.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`status-${row.id}`} className="text-caption font-medium">
                Status
              </label>
              <select
                id={`status-${row.id}`}
                value={status}
                onChange={(event) => setStatus(event.target.value as EnquiryStatus)}
                className={cn(FIELD, 'h-control w-auto min-w-40 py-0')}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" size="sm" loading={busy}>
              Save and notify
            </Button>
            <span role="status" className="text-caption text-muted-foreground">
              {saved ? 'Saved.' : ''}
            </span>
          </div>
        </form>
      )}

      <ContactLog row={row} locked={withdrawn} />
    </li>
  );
}

/**
 * Suggested bands: search live acts, or type a name for a band that is not on
 * Curatix. A listed act keeps its id so the customer&apos;s page can link to it.
 */
function BandEditor({
  id,
  bands,
  onChange,
}: {
  id: string;
  bands: Suggestion[];
  onChange: (next: Suggestion[]) => void;
}) {
  const [term, setTerm] = React.useState('');
  const search = useDebouncedValue(term.trim(), 250);
  const [results, setResults] = React.useState<PerformerCard[]>([]);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (search.length < 2) {
      setResults([]);
      setFailed(false);
      return;
    }
    let live = true;
    fetchPerformers({ q: search })
      .then((page) => {
        if (!live) return;
        setResults(page.data.slice(0, 6));
        setFailed(false);
      })
      .catch(() => {
        if (!live) return;
        setResults([]);
        setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [search]);

  const has = (candidate: Suggestion) =>
    bands.some((band) =>
      candidate.performer_id
        ? band.performer_id === candidate.performer_id
        : band.name.toLowerCase() === candidate.name.toLowerCase(),
    );

  const add = (candidate: Suggestion) => {
    if (!candidate.name.trim() || has(candidate)) return;
    onChange([...bands, candidate]);
    setTerm('');
    setResults([]);
  };

  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-caption font-medium">Suggested bands</legend>
      {bands.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {bands.map((band, index) => (
            <li
              key={`${band.performer_id ?? 'free'}-${band.name}`}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted py-0.5 pl-3 pr-1 text-body-sm"
            >
              <span className="truncate">
                {band.name}
                {band.performer_id ? '' : ' (not listed)'}
              </span>
              <button
                type="button"
                aria-label={`Remove ${band.name}`}
                onClick={() => onChange(bands.filter((_, at) => at !== index))}
                className="inline-flex size-7 items-center justify-center rounded-full hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-caption text-muted-foreground">None yet.</p>
      )}

      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          onKeyDown={(event) => {
            // Enter adds what was typed; it must not submit the whole update.
            if (event.key === 'Enter') {
              event.preventDefault();
              add({ name: term.trim() });
            }
          }}
          aria-label="Search live acts or type a band name"
          aria-describedby={`bands-hint-${id}`}
          placeholder="Search acts on Curatix, or type any band name"
          className={cn(FIELD, 'min-w-0 flex-1')}
          maxLength={120}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!term.trim()}
          onClick={() => add({ name: term.trim() })}
        >
          <Plus className="size-3.5" aria-hidden />
          Add name
        </Button>
      </div>
      <p id={`bands-hint-${id}`} className="text-caption text-muted-foreground">
        Pick a live act to link it on the customer&apos;s page, or add a plain name for a band that is
        not listed.
      </p>

      {failed ? (
        <p role="alert" className="text-caption text-muted-foreground">
          Could not search acts. You can still add a name.
        </p>
      ) : null}
      {results.length > 0 ? (
        <ul aria-label="Matching acts" className="flex flex-col gap-1">
          {results.map((act) => (
            <li key={act.id}>
              <button
                type="button"
                disabled={has({ performer_id: act.id, name: act.stage_name })}
                onClick={() => add({ performer_id: act.id, name: act.stage_name })}
                className="flex min-h-control w-full items-center justify-between gap-3 rounded-md border border-border px-3 text-left text-body-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <span className="truncate font-medium">{act.stage_name}</span>
                <span className="shrink-0 text-caption text-muted-foreground">
                  {act.city}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </fieldset>
  );
}

/** What has been done so far, newest first, and a form to log the next contact. */
function ContactLog({ row, locked }: { row: AdminEnquiry; locked: boolean }) {
  const client = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [channel, setChannel] = React.useState<ContactChannel>('phone');
  const [contacted, setContacted] = React.useState<ContactedParty>('customer');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const contacts = [...(row.contacts ?? [])].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!note.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await addEnquiryContact(row.id, { channel, contacted, note: note.trim() });
      setNote('');
      setOpen(false);
      void client.invalidateQueries({ queryKey: ['admin', 'enquiries'] });
    } catch (thrown) {
      setError(errorMessage(thrown));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby={`contacts-${row.id}`}
      className="flex flex-col gap-2 border-t border-border pt-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`contacts-${row.id}`} className="text-caption font-medium">
          Contact log ({contacts.length})
        </h3>
        {!locked ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <Plus className="size-3.5" aria-hidden />
            Add contact
          </Button>
        ) : null}
      </div>

      {open ? (
        <form
          onSubmit={submit}
          className="flex flex-col gap-2 rounded-lg border border-border bg-sunken p-3"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`channel-${row.id}`} className="text-caption font-medium">
                Channel
              </label>
              <select
                id={`channel-${row.id}`}
                value={channel}
                onChange={(event) => setChannel(event.target.value as ContactChannel)}
                className={cn(FIELD, 'h-control py-0')}
              >
                {CHANNELS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`who-${row.id}`} className="text-caption font-medium">
                Contacted
              </label>
              <select
                id={`who-${row.id}`}
                value={contacted}
                onChange={(event) => setContacted(event.target.value as ContactedParty)}
                className={cn(FIELD, 'h-control py-0')}
              >
                <option value="customer">The customer</option>
                <option value="band">A band</option>
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`contact-note-${row.id}`} className="text-caption font-medium">
              What was said
            </label>
            <textarea
              id={`contact-note-${row.id}`}
              value={note}
              rows={2}
              maxLength={2000}
              required
              onChange={(event) => setNote(event.target.value)}
              className={FIELD}
            />
          </div>
          {error ? (
            <p role="alert" className="text-caption text-muted-foreground">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={busy} disabled={!note.trim()}>
              Log contact
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {contacts.length === 0 ? (
        <p className="text-caption text-muted-foreground">Nobody has been contacted yet.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {contacts.map((contact) => (
            <li key={contact.id} className="rounded-lg bg-muted p-3 text-body-sm">
              <p className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
                <span className="font-medium text-foreground">
                  {contact.channel_display} with {contact.contacted === 'band' ? 'a band' : 'the customer'}
                </span>
                <time dateTime={contact.created_at}>
                  {new Date(contact.created_at).toLocaleString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </time>
                {contact.admin_email ? <span className="truncate">{contact.admin_email}</span> : null}
              </p>
              <p className="mt-1 whitespace-pre-line text-foreground">{contact.note}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
