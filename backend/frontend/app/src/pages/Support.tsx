import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy } from 'lucide-react';
import { Add, MessageQuestion, Star1 } from 'iconsax-reactjs';
import { api } from '@/contexts/AuthContext';
import { useSEO } from '@/hooks/useSEO';
import { cn } from '@/lib/utils';
import { timeAgo } from '@/lib/homeFeed';
import { AppSidebar } from '@/components/layout/Rail';
import { ActionScreen, ErrorLine, Fact, ResultView, StatusPill } from '@/components/booking/BookingScreen';
import { PRIMARY_BUTTON, SECONDARY_BUTTON, TEXT_BUTTON } from '@/components/booking/bookingStyles';
import { LINE_INPUT, LINE_TEXTAREA } from '@/components/ui/fieldStyles';
import { Bone } from '@/components/ui/skeletons';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/sonner';
import type { StatusTone } from '@/lib/bookingStatus';

/*
 * Help & support: tickets. Each ticket has a reference (MAL-XXXXXX), a topic, a status the team updates,
 * the conversation with MyArteLab Support, and a rating once it is resolved.
 */

type Status = 'open' | 'in_progress' | 'awaiting_user' | 'resolved' | 'closed';
interface TicketMessage {
  id: string;
  author: 'user' | 'support' | 'system';
  body: string;
  createdAt: string;
}
interface Ticket {
  ticketId: string;
  subject: string;
  category: string;
  reference: string;
  status: Status;
  unread: boolean;
  createdAt: string;
  lastMessageAt: string;
  resolvedAt?: string;
  closedAt?: string;
  feedback: { rating: number; comment: string } | null;
  messages?: TicketMessage[];
  preview?: string;
  lastAuthor?: string;
}

const TOPICS: { value: string; label: string; hint: string }[] = [
  { value: 'payments', label: 'Payments', hint: 'Booking payments, escrow, releases, refunds' },
  { value: 'wallet', label: 'Wallet', hint: 'Deposits, withdrawals, balances, network fees' },
  { value: 'bookings', label: 'Bookings', hint: 'Requests, delivery, disputes' },
  { value: 'opportunities', label: 'Opportunities', hint: 'Posting, applying, project work' },
  { value: 'account', label: 'Account', hint: 'Sign in, profile, email, settings' },
  { value: 'verification', label: 'Verification', hint: 'Getting or keeping the verified badge' },
  { value: 'technical', label: 'App problem', hint: 'Something is broken or not loading' },
  { value: 'safety', label: 'Safety & report', hint: 'Scams, abuse, impersonation' },
  { value: 'other', label: 'Something else', hint: 'Anything not listed' },
];
const topicLabel = (v: string) => TOPICS.find((t) => t.value === v)?.label || v;

const STATUS: Record<Status, { label: string; tone: StatusTone }> = {
  open: { label: 'Open', tone: 'action' },
  in_progress: { label: 'In progress', tone: 'action' },
  awaiting_user: { label: 'Awaiting you', tone: 'waiting' },
  resolved: { label: 'Resolved', tone: 'done' },
  closed: { label: 'Closed', tone: 'stopped' },
};
const isActive = (s: Status) => s === 'open' || s === 'in_progress' || s === 'awaiting_user';
type ApiError = { response?: { status?: number; data?: { error?: string; message?: string } } };
const errorText = (e: unknown, fallback: string) => (e as ApiError)?.response?.data?.error || (e as ApiError)?.response?.data?.message || fallback;
const fullDate = (d?: string) => (d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const go = (path: string) => window.history.pushState({}, '', path);

/** The page shell every Support view shares, so loading and loaded look the same. */
function Shell({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>
        <section aria-label={label} className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto px-1 lg:px-0 pb-16 flex flex-col">
          {children}
        </section>
      </div>
    </div>
  );
}

/** /support lists tickets; /support/MAL-XXXXXX opens one. App passes the ticket number from the path. */
export function Support({ ticketId }: { ticketId?: string }) {
  return ticketId ? <TicketView key={ticketId} ticketId={ticketId.toUpperCase()} /> : <TicketList />;
}

// ---------- List ----------

function ListSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading tickets" className="flex flex-col" data-testid="skeleton">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="py-4 border-b border-black/[0.06] dark:border-[#2f3336]">
          <div className="flex items-center justify-between gap-4">
            <Bone className="h-4" style={{ width: `${58 - (i % 3) * 9}%` }} />
            <Bone className="h-[30px] w-[92px]" />
          </div>
          <Bone className="mt-2.5 h-3 w-40" />
          <Bone className="mt-3 h-3" style={{ width: `${82 - (i % 2) * 18}%` }} />
        </div>
      ))}
    </div>
  );
}

function TicketList() {
  useSEO({ title: 'Help & support', noindex: true });
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'active' | 'past'>('active');
  // /support?new=1 opens the form straight away (from a closed ticket or a link).
  const [isNewOpen, setIsNewOpen] = useState(() => new URLSearchParams(window.location.search).get('new') === '1');
  useEffect(() => {
    if (!isNewOpen) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('new')) {
      url.searchParams.delete('new');
      window.history.replaceState(window.history.state, '', url.pathname + url.search);
    }
  }, [isNewOpen]);

  useEffect(() => {
    let live = true;
    api.get('/support/tickets').then(
      (res) => {
        if (!live) return;
        setTickets(res.data?.data?.tickets || []);
        setError('');
      },
      (e) => {
        if (!live) return;
        setError(errorText(e, 'Could not load your tickets.'));
        setTickets((t) => t || []);
      }
    );
    return () => {
      live = false;
    };
  }, []);

  const shown = useMemo(() => (tickets || []).filter((t) => (view === 'active' ? isActive(t.status) : !isActive(t.status))), [tickets, view]);
  const activeCount = (tickets || []).filter((t) => isActive(t.status)).length;

  return (
    <Shell label="Help and support">
      <div className="flex items-center justify-between gap-3 pt-2 min-h-[40px]">
        <h1 className="text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea] lg:text-[30px] lg:font-normal">Support</h1>
        <button
          type="button"
          onClick={() => setIsNewOpen(true)}
          className="h-[40px] pl-3 pr-4 rounded-full bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          data-testid="new-ticket"
        >
          <Add size={20} color="currentColor" variant="Linear" />
          New ticket
        </button>
      </div>
      <p className="mt-1 text-[15px] text-gray-500 dark:text-[#71767b]">Open a ticket and our team replies here and by email.</p>

      <div role="tablist" className="mt-5 flex gap-6 border-b border-black/[0.08] dark:border-[#2f3336]">
        {(['active', 'past'] as const).map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            type="button"
            onClick={() => setView(v)}
            className={cn(
              'relative h-[44px] text-[15px] font-medium cursor-pointer',
              view === v ? 'text-[#111827] dark:text-[#e7e9ea]' : 'text-gray-500 dark:text-[#71767b]'
            )}
          >
            {v === 'active' ? `Active${activeCount ? ` · ${activeCount}` : ''}` : 'Resolved & closed'}
            {view === v && <span className="absolute left-0 right-0 -bottom-px h-[2px] rounded-full bg-[#9747FF]" />}
          </button>
        ))}
      </div>

      {error && <ErrorLine>{error}</ErrorLine>}
      {tickets === null ? (
        <ListSkeleton />
      ) : shown.length === 0 ? (
        <div className="py-16 flex flex-col items-center text-center" data-testid="support-empty">
          <span className="w-14 h-14 rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
            <MessageQuestion size={28} color="currentColor" variant="Linear" />
          </span>
          <p className="mt-4 text-[17px] font-semibold text-[#111827] dark:text-[#e7e9ea]">{view === 'active' ? 'No open tickets' : 'Nothing here yet'}</p>
          <p className="mt-1 max-w-[300px] text-[15px] text-gray-500 dark:text-[#71767b]">
            {view === 'active' ? 'Need help with a payment, booking or your account? Open a ticket.' : 'Resolved and closed tickets appear here.'}
          </p>
          {view === 'active' && (
            <button type="button" onClick={() => setIsNewOpen(true)} className={cn(SECONDARY_BUTTON, 'mt-5 w-auto px-6 h-[44px]')}>
              Open a ticket
            </button>
          )}
        </div>
      ) : (
        <ul className="flex flex-col" data-testid="ticket-list">
          {shown.map((t) => (
            <li key={t.ticketId}>
              <a
                href={`/support/${t.ticketId}`}
                onClick={(e) => {
                  e.preventDefault();
                  go(`/support/${t.ticketId}`);
                }}
                className="block py-4 border-b border-black/[0.06] dark:border-[#2f3336] outline-none focus-visible:bg-gray-100 dark:focus-visible:bg-white/[0.04]"
                data-testid="ticket-row"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className={cn('min-w-0 flex-1 text-[16px] leading-snug text-[#111827] dark:text-[#e7e9ea] line-clamp-2', t.unread ? 'font-bold' : 'font-semibold')}>
                    {t.unread && <span aria-label="New reply" className="inline-block w-2 h-2 mr-2 mb-[2px] rounded-full bg-[#9747FF]" />}
                    {t.subject}
                  </p>
                  <StatusPill tone={STATUS[t.status].tone} label={STATUS[t.status].label} className="h-[28px] text-[12px] shrink-0" />
                </div>
                <p className="mt-1 text-[13px] text-gray-500 dark:text-[#71767b]">
                  <span className="font-medium tabular-nums">{t.ticketId}</span> · {topicLabel(t.category)} · {timeAgo(t.lastMessageAt)}
                </p>
                {t.preview && (
                  <p className="mt-1.5 text-[14px] text-gray-600 dark:text-[#8b98a5] line-clamp-1">
                    {t.lastAuthor === 'support' ? <span className="font-medium text-[#7a2fe0] dark:text-[#b17cff]">Support: </span> : null}
                    {t.preview}
                  </p>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}

      <NewTicket
        open={isNewOpen}
        onClose={() => setIsNewOpen(false)}
        onCreated={(t) => {
          setTickets((prev) => [t, ...(prev || [])]);
          setView('active');
        }}
      />
    </Shell>
  );
}

// ---------- New ticket ----------

function NewTicket({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (t: Ticket) => void }) {
  const [category, setCategory] = useState('');
  const [subject, setSubject] = useState('');
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<Ticket | null>(null);

  const reset = () => {
    setCategory('');
    setSubject('');
    setReference('');
    setDescription('');
    setError('');
    setCreated(null);
  };
  const close = () => {
    onClose();
    window.setTimeout(reset, 250);
  };
  const ready = category && subject.trim().length >= 5 && description.trim().length >= 20;

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.post('/support/tickets', { category, subject, reference, description });
      const t: Ticket = res.data.data.ticket;
      setCreated(t);
      onCreated({ ...t, preview: description.slice(0, 140), lastAuthor: 'user' });
    } catch (e) {
      setError(errorText(e, 'Could not open the ticket. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <ActionScreen
        open={open}
        onClose={close}
        title=""
        center
        testId="ticket-created"
        footer={
          <>
            <button
              type="button"
              className={PRIMARY_BUTTON}
              onClick={() => {
                close();
                go(`/support/${created.ticketId}`);
              }}
            >
              View ticket
            </button>
            <button type="button" className={cn(TEXT_BUTTON, 'text-gray-600 dark:text-[#8b98a5]')} onClick={close}>
              Done
            </button>
          </>
        }
      >
        <ResultView tone="success" title="Ticket opened" line={`Your reference is ${created.ticketId}. We've emailed you a copy and will reply here.`} />
      </ActionScreen>
    );
  }

  return (
    <ActionScreen
      open={open}
      onClose={close}
      title="New ticket"
      busy={busy}
      testId="new-ticket-screen"
      footer={
        <button type="button" onClick={submit} disabled={!ready || busy} className={PRIMARY_BUTTON} data-testid="submit-ticket">
          {busy ? <Spinner size="sm" variant="white" /> : 'Submit ticket'}
        </button>
      }
    >
      <div className="flex flex-col gap-6">
        <fieldset>
          <legend className="text-[14px] font-medium text-gray-500 dark:text-[#71767b]">Topic</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {TOPICS.map((t) => (
              <button
                key={t.value}
                type="button"
                aria-pressed={category === t.value}
                onClick={() => setCategory(t.value)}
                className={cn(
                  'min-h-[44px] px-3 rounded-[12px] border text-left text-[14px] font-medium cursor-pointer transition-colors',
                  category === t.value
                    ? 'border-[#9747FF] bg-[#9747FF]/[0.06] text-[#7a2fe0] dark:text-[#b17cff]'
                    : 'border-[#d5d8dd] dark:border-[#2f3336] text-[#111827] dark:text-[#e7e9ea] hover:bg-gray-50 dark:hover:bg-white/[0.04]'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          {category && <p className="mt-2 text-[13px] text-gray-500 dark:text-[#71767b]">{TOPICS.find((t) => t.value === category)?.hint}</p>}
        </fieldset>

        <label className="block">
          <span className="text-[14px] font-medium text-gray-500 dark:text-[#71767b]">Subject</span>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value.slice(0, 120))}
            placeholder="e.g. Withdrawal to my bank hasn't arrived"
            className={LINE_INPUT}
            data-testid="ticket-subject"
          />
        </label>

        <label className="block">
          <span className="text-[14px] font-medium text-gray-500 dark:text-[#71767b]">
            Reference <span className="font-normal">(optional)</span>
          </span>
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value.slice(0, 60))}
            placeholder="Booking ID, transaction ID or link"
            className={LINE_INPUT}
          />
        </label>

        <label className="block">
          <span className="text-[14px] font-medium text-gray-500 dark:text-[#71767b]">Details</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, 5000))}
            rows={5}
            placeholder="What happened, when it happened, and what you expected instead."
            className={cn(LINE_TEXTAREA, 'min-h-[132px]')}
            data-testid="ticket-description"
          />
          <span className="mt-1 flex justify-between text-[12px] text-gray-400 dark:text-[#71767b]">
            <span>{description.trim().length < 20 ? 'A few sentences help us solve it faster' : ''}</span>
            <span className="tabular-nums">{description.length}/5000</span>
          </span>
        </label>

        <p className="text-[13px] leading-relaxed text-gray-500 dark:text-[#71767b]">
          Never share your password or verification codes. MyArteLab Support will never ask for them.
        </p>
        {error && <ErrorLine>{error}</ErrorLine>}
      </div>
    </ActionScreen>
  );
}

// ---------- One ticket ----------

function TicketSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading ticket" data-testid="skeleton">
      <Bone className="mt-5 h-6 w-[70%]" />
      <div className="mt-3 flex items-center gap-3">
        <Bone className="h-[28px] w-[96px]" />
        <Bone className="h-3 w-28" />
      </div>
      <div className="mt-6 grid grid-cols-2 gap-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i}>
            <Bone className="h-3 w-16" />
            <Bone className="mt-2 h-3.5 w-24" />
          </div>
        ))}
      </div>
      <div className="mt-8 flex flex-col gap-4">
        <Bone className="ml-auto h-20 w-[78%] rounded-[18px]" />
        <Bone className="h-16 w-[72%] rounded-[18px]" />
      </div>
    </div>
  );
}

function Stars({ value, onChange, size = 30 }: { value: number; onChange?: (n: number) => void; size?: number }) {
  return (
    <div className="flex gap-1" role={onChange ? 'radiogroup' : undefined} aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => {
        const icon = <Star1 size={size} color="currentColor" variant={n <= value ? 'Bold' : 'Linear'} className={n <= value ? 'text-[#9747FF]' : 'text-gray-300 dark:text-[#333639]'} />;
        return onChange ? (
          <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => onChange(n)} className="p-0.5 cursor-pointer">
            {icon}
          </button>
        ) : (
          <span key={n}>{icon}</span>
        );
      })}
    </div>
  );
}

function TicketView({ ticketId }: { ticketId: string }) {
  useSEO({ title: `Ticket ${ticketId}`, noindex: true });
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [isCloseOpen, setIsCloseOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/support/tickets/${ticketId}`);
      setTicket(res.data.data.ticket);
      setError('');
    } catch (e) {
      if ((e as ApiError)?.response?.status === 404) setNotFound(true);
      else setError(errorText(e, 'Could not load this ticket.'));
    }
  }, [ticketId]);
  useEffect(() => {
    load();
    const id = window.setInterval(() => document.visibilityState === 'visible' && load(), 30000);
    return () => window.clearInterval(id);
  }, [load]);

  const count = ticket?.messages?.length || 0;
  useEffect(() => {
    if (count) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [count]);

  const send = async () => {
    const body = reply.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const res = await api.post(`/support/tickets/${ticketId}/messages`, { body });
      setTicket(res.data.data.ticket);
      setReply('');
    } catch (e) {
      toast.error(errorText(e, 'Message not sent. Try again.'));
    } finally {
      setSending(false);
    }
  };

  const closeTicket = async () => {
    setClosing(true);
    try {
      const res = await api.post(`/support/tickets/${ticketId}/close`);
      setTicket(res.data.data.ticket);
      setIsCloseOpen(false);
    } catch (e) {
      toast.error(errorText(e, 'Could not close the ticket.'));
    } finally {
      setClosing(false);
    }
  };

  const rate = async () => {
    if (!rating || ratingBusy) return;
    setRatingBusy(true);
    try {
      const res = await api.post(`/support/tickets/${ticketId}/feedback`, { rating, comment });
      setTicket(res.data.data.ticket);
      toast.success('Thanks for your feedback');
    } catch (e) {
      toast.error(errorText(e, 'Could not send your rating.'));
    } finally {
      setRatingBusy(false);
    }
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(ticketId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  const back = (
    <div className="pt-1 min-h-[44px] flex items-center">
      <button
        type="button"
        onClick={() => go('/support')}
        className="h-[44px] -ml-2 pl-2 pr-3 rounded-full inline-flex items-center gap-2 text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer"
      >
        <ArrowLeft className="w-[20px] h-[20px]" strokeWidth={1.9} />
        Support
      </button>
    </div>
  );

  if (notFound) {
    return (
      <Shell label="Ticket">
        {back}
        <div className="py-16 text-center">
          <p className="text-[17px] font-semibold text-[#111827] dark:text-[#e7e9ea]">Ticket not found</p>
          <p className="mt-1 text-[15px] text-gray-500 dark:text-[#71767b]">It may belong to another account.</p>
        </div>
      </Shell>
    );
  }

  if (!ticket) {
    return (
      <Shell label="Ticket">
        {back}
        {error ? <ErrorLine>{error}</ErrorLine> : <TicketSkeleton />}
      </Shell>
    );
  }

  const status = STATUS[ticket.status];
  const canReply = ticket.status !== 'closed';
  const canRate = (ticket.status === 'resolved' || ticket.status === 'closed') && !ticket.feedback;

  return (
    <Shell label={`Ticket ${ticket.ticketId}`}>
      {back}
      <h1 className="mt-3 text-[22px] leading-tight font-semibold text-[#111827] dark:text-[#e7e9ea] break-words" data-testid="ticket-subject-title">
        {ticket.subject}
      </h1>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <StatusPill tone={status.tone} label={status.label} className="h-[28px] text-[12px]" />
        <button type="button" onClick={copyId} className="inline-flex items-center gap-1.5 text-[14px] font-medium tabular-nums text-gray-500 dark:text-[#71767b] hover:text-[#111827] dark:hover:text-[#e7e9ea] cursor-pointer" aria-label={`Copy ticket number ${ticket.ticketId}`}>
          {ticket.ticketId}
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>

      {ticket.status === 'awaiting_user' && (
        <p className="mt-4 p-3 rounded-[14px] bg-amber-50 dark:bg-amber-500/10 text-[14px] text-amber-800 dark:text-amber-300">Support is waiting for your reply.</p>
      )}

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 pb-5 border-b border-black/[0.06] dark:border-[#2f3336]">
        <Fact label="Topic" value={topicLabel(ticket.category)} />
        <Fact label="Opened" value={fullDate(ticket.createdAt)} />
        <Fact label="Reference" value={ticket.reference || '—'} />
        <Fact label="Last update" value={timeAgo(ticket.lastMessageAt)} />
      </dl>

      <ol className="mt-5 flex flex-col gap-4" data-testid="ticket-thread" aria-label="Conversation">
        {(ticket.messages || []).map((m) =>
          m.author === 'system' ? (
            <li key={m.id} className="text-center text-[12px] text-gray-500 dark:text-[#71767b]">
              {m.body} · {timeAgo(m.createdAt)}
            </li>
          ) : (
            <li key={m.id} className={cn('flex flex-col max-w-[88%]', m.author === 'user' ? 'self-end items-end' : 'self-start items-start')}>
              <span className="mb-1 text-[12px] font-medium text-gray-500 dark:text-[#71767b]">
                {m.author === 'user' ? 'You' : <span className="text-[#7a2fe0] dark:text-[#b17cff]">MyArteLab Support</span>} · {timeAgo(m.createdAt)}
              </span>
              <div
                className={cn(
                  'px-4 py-3 rounded-[18px] text-[15px] leading-relaxed whitespace-pre-wrap break-words',
                  m.author === 'user'
                    ? 'bg-[#9747FF] text-white rounded-br-[6px]'
                    : 'bg-white dark:bg-[#16181c] border border-black/[0.06] dark:border-[#2f3336] text-[#111827] dark:text-[#e7e9ea] rounded-bl-[6px]'
                )}
              >
                {m.body}
              </div>
            </li>
          )
        )}
      </ol>
      <div ref={endRef} />

      {canRate && (
        <div className="mt-8 p-5 rounded-[20px] border border-black/[0.08] dark:border-[#2f3336]" data-testid="ticket-feedback">
          <p className="text-[16px] font-semibold text-[#111827] dark:text-[#e7e9ea]">How did we do?</p>
          <p className="mt-0.5 text-[14px] text-gray-500 dark:text-[#71767b]">Rate the help you received on this ticket.</p>
          <div className="mt-3">
            <Stars value={rating} onChange={setRating} />
          </div>
          {rating > 0 && (
            <>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value.slice(0, 1000))}
                placeholder="Anything we could do better? (optional)"
                rows={2}
                className={cn(LINE_TEXTAREA, 'mt-3')}
              />
              <button type="button" onClick={rate} disabled={ratingBusy} className={cn(PRIMARY_BUTTON, 'mt-4 h-[46px]')}>
                {ratingBusy ? <Spinner size="sm" variant="white" /> : 'Send rating'}
              </button>
            </>
          )}
        </div>
      )}
      {ticket.feedback && (
        <div className="mt-8 flex items-center gap-3 text-[14px] text-gray-500 dark:text-[#71767b]">
          <Stars value={ticket.feedback.rating} size={18} />
          <span>Your rating</span>
        </div>
      )}

      {canReply ? (
        <div className="mt-8 pt-4 border-t border-black/[0.06] dark:border-[#2f3336]">
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value.slice(0, 5000))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send();
            }}
            placeholder={ticket.status === 'resolved' ? 'Still need help? Reply to reopen this ticket' : 'Write a reply'}
            rows={3}
            className={cn(LINE_TEXTAREA, 'min-h-[88px]')}
            data-testid="ticket-reply"
          />
          <div className="mt-3 flex items-center gap-3">
            <button type="button" onClick={send} disabled={!reply.trim() || sending} className={cn(PRIMARY_BUTTON, 'h-[46px] flex-1')} data-testid="send-reply">
              {sending ? <Spinner size="sm" variant="white" /> : 'Send reply'}
            </button>
            <button type="button" onClick={() => setIsCloseOpen(true)} className={cn(SECONDARY_BUTTON, 'h-[46px] w-auto px-5')} data-testid="close-ticket">
              Close ticket
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-8 pt-4 border-t border-black/[0.06] dark:border-[#2f3336] text-center">
          <p className="text-[14px] text-gray-500 dark:text-[#71767b]">This ticket is closed{ticket.closedAt ? ` · ${fullDate(ticket.closedAt)}` : ''}.</p>
          <button type="button" onClick={() => go('/support?new=1')} className={cn(TEXT_BUTTON, 'mt-1 text-[#9747FF] w-auto px-4 mx-auto')}>
            Open a new ticket
          </button>
        </div>
      )}

      <ActionScreen
        open={isCloseOpen}
        onClose={() => setIsCloseOpen(false)}
        title="Close this ticket?"
        busy={closing}
        footer={
          <>
            <button type="button" onClick={closeTicket} disabled={closing} className={PRIMARY_BUTTON} data-testid="confirm-close">
              {closing ? <Spinner size="sm" variant="white" /> : 'Close ticket'}
            </button>
            <button type="button" onClick={() => setIsCloseOpen(false)} className={cn(TEXT_BUTTON, 'text-gray-600 dark:text-[#8b98a5]')}>
              Keep open
            </button>
          </>
        }
      >
        <p className="text-[15px] text-gray-600 dark:text-[#8b98a5]">Close it if your issue is sorted. You won't be able to reply on it afterwards, but you can always open a new ticket.</p>
      </ActionScreen>
    </Shell>
  );
}
