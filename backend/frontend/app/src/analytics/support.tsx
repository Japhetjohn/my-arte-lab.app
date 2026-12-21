import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Star1 } from 'iconsax-reactjs';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/spinner';
import { StatusPill } from '@/components/booking/BookingScreen';
import { LINE_TEXTAREA } from '@/components/ui/fieldStyles';
import type { StatusTone } from '@/lib/bookingStatus';
import { dash, errorText, useDash } from './api';
import { ago, dateTime, num } from './format';
import { ErrorBox, FilterRow, INK, KeyList, Loading, MUTED, PageTitle, Pager, SearchField, Section, Segmented, Select, Table, Tile, TileGrid } from './ui';
import type { Go } from './pages';

/*
 * Support desk: every ticket users open in the app. Reply (the user gets an in-app notification and an email),
 * add internal notes only the team sees, set status and priority.
 */

type Status = 'open' | 'in_progress' | 'awaiting_user' | 'resolved' | 'closed';
type Priority = 'low' | 'normal' | 'high' | 'urgent';
interface TicketRow {
  ticketId: string; subject: string; category: string; status: Status; priority: Priority; reference: string; unread: boolean;
  user: { id: string | null; name: string; email?: string; role?: string };
  preview: string; lastAuthor: string; replies: number; createdAt: string; lastMessageAt: string; firstResponseAt?: string; resolvedAt?: string; rating: number | null;
}
interface TicketDetail extends TicketRow {
  user: TicketRow['user'] & { joinedAt?: string; verified?: boolean };
  feedback: { rating: number; comment: string; at: string } | null;
  closedAt?: string;
  messages: Array<{ id: string; author: 'user' | 'support' | 'system'; internal: boolean; body: string; createdAt: string }>;
  otherTickets: Array<{ ticketId: string; subject: string; status: Status; createdAt: string }>;
}
interface SupportList {
  total: number; page: number; limit: number; tickets: TicketRow[];
  counts: Record<Status | 'active' | 'unread', number>;
  satisfaction: { average: number; ratings: number } | null;
  firstResponseMinutes: number | null;
}

const STATUS: Record<Status, { label: string; tone: StatusTone }> = {
  open: { label: 'Open', tone: 'action' },
  in_progress: { label: 'In progress', tone: 'action' },
  awaiting_user: { label: 'Awaiting user', tone: 'waiting' },
  resolved: { label: 'Resolved', tone: 'done' },
  closed: { label: 'Closed', tone: 'stopped' }
};
const PRIORITY: Record<Priority, string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };
const PRIORITY_TEXT: Record<Priority, string> = {
  urgent: 'text-red-600 dark:text-red-400',
  high: 'text-amber-700 dark:text-amber-400',
  normal: 'text-gray-600 dark:text-[#8b98a5]',
  low: 'text-gray-400 dark:text-[#71767b]'
};
const TOPICS: Array<[string, string]> = [
  ['', 'All topics'], ['payments', 'Payments'], ['wallet', 'Wallet'], ['bookings', 'Bookings'], ['opportunities', 'Opportunities'],
  ['account', 'Account'], ['verification', 'Verification'], ['technical', 'App problem'], ['safety', 'Safety & report'], ['other', 'Something else']
];
const topicLabel = (v: string) => TOPICS.find(([k]) => k === v)?.[1] || v;
const duration = (min: number | null) => (min == null ? '—' : min < 60 ? `${min} min` : min < 1440 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`);

const StatusTag = ({ status }: { status: Status }) => <StatusPill tone={STATUS[status].tone} label={STATUS[status].label} />;
const PriorityTag = ({ p }: { p: Priority }) => <span className={cn('text-[13px] font-medium whitespace-nowrap', PRIORITY_TEXT[p])}>{PRIORITY[p]}</span>;

export function SupportPage({ go, initial }: { go: Go; initial: URLSearchParams }) {
  const [view, setView] = useState(initial.get('view') || 'active');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [priority, setPriority] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const id = setTimeout(() => setDq(q), 300);
    return () => clearTimeout(id);
  }, [q]);
  const filterKey = JSON.stringify([view, dq, priority, category]);
  const [lastKey, setLastKey] = useState(filterKey);
  if (lastKey !== filterKey) {
    setLastKey(filterKey);
    setPage(1);
  }
  const state = useDash<SupportList>('/support', { view, q: dq, priority, category, page });
  const d = state.data;

  return (
    <>
      <PageTitle title="Support" line="Tickets from users. Replies reach them in the app and by email." />
      {d && (
        <TileGrid>
          <Tile label="Needs a reply" value={num(d.counts.unread)} sub="new messages from users" onClick={() => setView('active')} />
          <Tile label="Active" value={num(d.counts.active)} sub={`${num(d.counts.open)} open · ${num(d.counts.awaiting_user)} awaiting user`} />
          <Tile label="First response" value={duration(d.firstResponseMinutes)} sub="average time to first reply" />
          <Tile label="Satisfaction" value={d.satisfaction ? `${d.satisfaction.average} / 5` : '—'} sub={d.satisfaction ? `${num(d.satisfaction.ratings)} rating${d.satisfaction.ratings === 1 ? '' : 's'}` : 'no ratings yet'} />
        </TileGrid>
      )}
      <div className="mt-8 mb-5">
        <Segmented
          ariaLabel="Ticket view"
          value={view}
          onChange={setView}
          options={[
            ['active', `Active${d ? ` · ${d.counts.active}` : ''}`],
            ['open', 'Open'],
            ['in_progress', 'In progress'],
            ['awaiting_user', 'Awaiting user'],
            ['resolved', 'Resolved'],
            ['closed', 'Closed'],
            ['all', 'All']
          ]}
        />
      </div>
      <FilterRow>
        <SearchField value={q} onChange={setQ} placeholder="Search ticket, subject, reference, user" />
        <Select ariaLabel="Priority" value={priority} onChange={setPriority} options={[['', 'Any priority'], ['urgent', 'Urgent'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low']]} />
        <Select ariaLabel="Topic" value={category} onChange={setCategory} options={TOPICS} />
      </FilterRow>
      {state.error && !d ? (
        <ErrorBox text={state.error} onRetry={state.reload} />
      ) : !d ? (
        <Loading line="Loading tickets…" />
      ) : (
        <>
          <Table
            rows={d.tickets}
            rowKey={(t) => t.ticketId}
            onRow={(t) => go(`support/${t.ticketId}`)}
            empty={view === 'active' ? 'No active tickets. All caught up.' : 'No tickets match.'}
            columns={[
              {
                head: 'Ticket',
                className: 'min-w-[280px]',
                cell: (t) => (
                  <span className="block min-w-0">
                    <span className={cn('flex items-center gap-2 text-[15px]', INK, t.unread ? 'font-bold' : 'font-medium')}>
                      {t.unread && <span aria-label="New message" className="w-2 h-2 shrink-0 rounded-full bg-[#9747FF]" />}
                      <span className="truncate">{t.subject}</span>
                    </span>
                    <span className={cn('block text-[13px] truncate', MUTED)}>
                      <span className="tabular-nums">{t.ticketId}</span> · {t.lastAuthor === 'support' ? 'You: ' : ''}{t.preview}
                    </span>
                  </span>
                )
              },
              { head: 'User', cell: (t) => <span className="block min-w-0"><span className={cn('block text-[14px] truncate', INK)}>{t.user.name}</span><span className={cn('block text-[13px] truncate', MUTED)}>{t.user.email}</span></span> },
              { head: 'Topic', cell: (t) => <span className="whitespace-nowrap">{topicLabel(t.category)}</span> },
              { head: 'Priority', cell: (t) => <PriorityTag p={t.priority} /> },
              { head: 'Status', cell: (t) => <StatusTag status={t.status} /> },
              { head: 'Updated', cell: (t) => <span className="whitespace-nowrap">{ago(t.lastMessageAt)}</span> }
            ]}
          />
          <Pager page={d.page} total={d.total} limit={d.limit} onPage={setPage} />
        </>
      )}
    </>
  );
}

export function SupportTicketPage({ id, go }: { id: string; go: Go }) {
  const state = useDash<{ ticket: TicketDetail }>(`/support/${encodeURIComponent(id)}`);
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const [nextStatus, setNextStatus] = useState<'awaiting_user' | 'in_progress' | 'resolved'>('awaiting_user');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const t = ticket || state.data?.ticket || null;
  const count = t?.messages.length || 0;
  useEffect(() => {
    if (count) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [count]);

  const back = (
    <button type="button" onClick={() => go('support')} className={cn('mb-4 inline-flex items-center gap-2 text-[15px] font-medium hover:text-[#9747FF] cursor-pointer', MUTED)}>
      <ArrowLeft size={18} color="currentColor" /> Support
    </button>
  );
  if (state.error && !t) return <>{back}<ErrorBox text={state.error} onRetry={state.reload} /></>;
  if (!t) return <>{back}<Loading line="Loading ticket…" /></>;

  const run = async (fn: () => Promise<{ data: { data: { ticket: TicketDetail } } }>) => {
    setBusy(true);
    setError('');
    try {
      const r = await fn();
      setTicket(r.data.data.ticket);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    const body = text.trim();
    if (!body || busy) return;
    const ok = await run(() =>
      mode === 'note'
        ? dash.post(`/support/${t.ticketId}/note`, { body })
        : dash.post(`/support/${t.ticketId}/reply`, { body, status: nextStatus })
    );
    if (ok) setText('');
  };
  const patch = (body: { status?: Status; priority?: Priority }) => run(() => dash.patch(`/support/${t.ticketId}`, body));
  const closed = t.status === 'closed';

  return (
    <>
      {back}
      <PageTitle
        title={t.subject}
        line={`${t.ticketId} · ${topicLabel(t.category)} · opened ${dateTime(t.createdAt)}`}
        right={<StatusTag status={t.status} />}
      />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <ol className="flex flex-col gap-5" aria-label="Conversation">
            {t.messages.map((m) =>
              m.author === 'system' ? (
                <li key={m.id} className={cn('text-center text-[12px]', MUTED)}>{m.body} · {ago(m.createdAt)}</li>
              ) : (
                <li key={m.id} className={cn('flex flex-col max-w-[88%]', m.author === 'support' ? 'self-end items-end' : 'self-start items-start')}>
                  <span className={cn('mb-1 text-[12px] font-medium', MUTED)}>
                    {m.internal ? 'Internal note' : m.author === 'support' ? 'MyArteLab Support' : t.user.name} · {dateTime(m.createdAt)}
                  </span>
                  <div
                    className={cn(
                      'px-4 py-3 rounded-[18px] text-[15px] leading-relaxed whitespace-pre-wrap break-words',
                      m.internal
                        ? 'bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200'
                        : m.author === 'support'
                          ? 'bg-[#9747FF] text-white rounded-br-[6px]'
                          : 'bg-black/[0.04] dark:bg-[#16181c] text-[#111827] dark:text-[#e7e9ea] rounded-bl-[6px]'
                    )}
                  >
                    {m.body}
                  </div>
                </li>
              )
            )}
          </ol>
          <div ref={endRef} />

          {closed ? (
            <p className={cn('mt-10 text-[14px] text-center', MUTED)}>This ticket is closed. Reopen it from Status to reply.</p>
          ) : (
            <div className="mt-10 pt-5 border-t border-black/[0.06] dark:border-[#2f3336]">
              <Segmented ariaLabel="Message type" value={mode} onChange={setMode} options={[['reply', 'Reply to user'], ['note', 'Internal note']]} />
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, 5000))}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}
                rows={4}
                placeholder={mode === 'note' ? 'Only the team sees notes.' : `Write to ${t.user.name.split(' ')[0] || 'the user'}. They get it in the app and by email.`}
                className={cn(LINE_TEXTAREA, 'mt-4 min-h-[112px]')}
              />
              {error && <p role="alert" className="mt-3 text-[14px] text-red-600 dark:text-red-400">{error}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                {mode === 'reply' && (
                  <label className={cn('flex items-center gap-2 text-[14px]', MUTED)}>
                    Then set
                    <Select ariaLabel="Status after reply" value={nextStatus} onChange={(v) => setNextStatus(v as typeof nextStatus)} options={[['awaiting_user', 'Awaiting user'], ['in_progress', 'In progress'], ['resolved', 'Resolved']]} />
                  </label>
                )}
                <button
                  type="button"
                  onClick={submit}
                  disabled={!text.trim() || busy}
                  className="ml-auto h-[44px] px-6 rounded-[12px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {busy ? <Spinner size="sm" variant="white" /> : mode === 'note' ? 'Add note' : 'Send reply'}
                </button>
              </div>
            </div>
          )}
        </div>

        <aside className="flex flex-col gap-8 min-w-0">
          <Section title="Ticket">
            <div className="flex flex-col gap-4">
              <label className="block">
                <span className={cn('block text-[13px]', MUTED)}>Status</span>
                <Select ariaLabel="Status" value={t.status} onChange={(v) => patch({ status: v as Status })} options={(Object.keys(STATUS) as Status[]).map((s) => [s, STATUS[s].label])} />
              </label>
              <label className="block">
                <span className={cn('block text-[13px]', MUTED)}>Priority</span>
                <Select ariaLabel="Priority" value={t.priority} onChange={(v) => patch({ priority: v as Priority })} options={(Object.keys(PRIORITY) as Priority[]).map((p) => [p, PRIORITY[p]])} />
              </label>
              <KeyList rows={[
                ['Reference', t.reference || '—'],
                ['First reply', t.firstResponseAt ? ago(t.firstResponseAt) : 'Not yet'],
                ['Resolved', t.resolvedAt ? dateTime(t.resolvedAt) : '—']
              ]} />
            </div>
          </Section>

          <Section title="User">
            <button type="button" onClick={() => t.user.id && go(`users/${t.user.id}`)} className="text-left hover:text-[#9747FF] cursor-pointer">
              <span className={cn('block text-[16px] font-semibold', INK)}>{t.user.name}</span>
              <span className={cn('block text-[14px] break-all', MUTED)}>{t.user.email}</span>
            </button>
            <div className="mt-3">
              <KeyList rows={[
                ['Account', t.user.role ? t.user.role.charAt(0).toUpperCase() + t.user.role.slice(1) : '—'],
                ['Verified', t.user.verified ? 'Yes' : 'No'],
                ['Joined', t.user.joinedAt ? dateTime(t.user.joinedAt) : '—']
              ]} />
            </div>
          </Section>

          {t.feedback && (
            <Section title="Feedback">
              <div className="flex gap-0.5" aria-label={`${t.feedback.rating} out of 5`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star1 key={n} size={20} color="currentColor" variant={n <= t.feedback!.rating ? 'Bold' : 'Linear'} className={n <= t.feedback!.rating ? 'text-[#9747FF]' : 'text-gray-300 dark:text-[#333639]'} />
                ))}
              </div>
              {t.feedback.comment && <p className={cn('mt-2 text-[14px] whitespace-pre-wrap', INK)}>{t.feedback.comment}</p>}
            </Section>
          )}

          {t.otherTickets.length > 0 && (
            <Section title="Other tickets from this user">
              <ul className="flex flex-col gap-3">
                {t.otherTickets.map((o) => (
                  <li key={o.ticketId}>
                    <button type="button" onClick={() => go(`support/${o.ticketId}`)} className="w-full text-left hover:text-[#9747FF] cursor-pointer">
                      <span className={cn('block text-[14px] font-medium truncate', INK)}>{o.subject}</span>
                      <span className={cn('block text-[12px]', MUTED)}>{o.ticketId} · {STATUS[o.status].label} · {ago(o.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </aside>
      </div>
    </>
  );
}
