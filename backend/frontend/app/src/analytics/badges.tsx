import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/spinner';
import { StatusPill } from '@/components/booking/BookingScreen';
import { LINE_INPUT } from '@/components/ui/fieldStyles';
import type { StatusTone } from '@/lib/bookingStatus';
import { dash, errorText, useDash } from './api';
import { date, num, usdc } from './format';
import { ErrorBox, INK, Loading, MUTED, PageTitle, Section, Segmented, Select, Table, Tile, TileGrid } from './ui';
import type { Go } from './pages';

/*
 * Verified badges given by the team: one-month giveaways (or longer) and permanent team badges.
 * A grant for a later month starts on the 1st of that month. Cancelling puts back whatever badge the user had before.
 */

type GrantStatus = 'scheduled' | 'active' | 'ended' | 'cancelled';
interface Grant {
  id: string; kind: 'giveaway' | 'team'; months: number | null; permanent: boolean; note: string;
  startsAt: string; endsAt: string | null; status: GrantStatus; grantedBy: string; createdAt: string; cancelledAt?: string; cancelledBy?: string;
  user: { id: string; name: string; email?: string; role?: string };
}
interface Lookup { id: string; name: string; email: string; role: string; badge: 'founder' | 'permanent' | 'active' | 'none'; badgeUntil: string | null; badgeSource: string | null }

const STATUS: Record<GrantStatus, { label: string; tone: StatusTone }> = {
  scheduled: { label: 'Starts later', tone: 'waiting' },
  active: { label: 'Active', tone: 'done' },
  ended: { label: 'Ended', tone: 'stopped' },
  cancelled: { label: 'Cancelled', tone: 'alert' }
};

/** "Starting today", then the next 12 calendar months as YYYY-MM. */
function monthOptions(): Array<[string, string]> {
  const now = new Date();
  const out: Array<[string, string]> = [['now', 'Starting today']];
  for (let i = 1; i <= 12; i += 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    out.push([`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })]);
  }
  return out;
}
const LENGTHS: Array<[string, string]> = [['1', '1 month'], ['2', '2 months'], ['3', '3 months'], ['6', '6 months'], ['12', '12 months'], ['permanent', 'Permanent (team)']];

function badgeLine(u: Lookup) {
  if (u.badge === 'founder') return 'Founder: already has a permanent badge.';
  if (u.badge === 'permanent') return 'Already has a permanent badge.';
  if (u.badge === 'active' && u.badgeSource === 'grant') return `Gifted badge until ${date(u.badgeUntil)}. Cancel it below to give a new one.`;
  if (u.badge === 'active') return `Verified until ${date(u.badgeUntil)} (paid). A giveaway adds its months after that.`;
  return 'Not verified.';
}

function GiveBadge({ onDone }: { onDone: () => void }) {
  const months = useMemo(monthOptions, []);
  const [email, setEmail] = useState('');
  const [start, setStart] = useState('now');
  const [length, setLength] = useState('1');
  const [note, setNote] = useState('');
  const [found, setFound] = useState<Lookup | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  // Who the email belongs to, shown before giving the badge.
  useEffect(() => {
    const clean = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(clean)) return undefined;
    let live = true;
    const id = setTimeout(() => {
      dash.get('/badges/lookup', { params: { email: clean } })
        .then((r) => { if (live) setFound(r.data?.data?.user || null); })
        .catch(() => { if (live) setFound(undefined); });
    }, 350);
    return () => { live = false; clearTimeout(id); };
  }, [email]);
  const validEmail = /^\S+@\S+\.\S+$/.test(email.trim());
  const shown = validEmail ? found : undefined;

  const permanent = length === 'permanent';
  const blocked = !shown || shown.badge === 'founder' || shown.badge === 'permanent' || (shown.badge === 'active' && shown.badgeSource === 'grant');
  const submit = async () => {
    if (blocked || busy) return;
    setBusy(true);
    setError('');
    setDone('');
    try {
      const r = await dash.post('/badges', { email: email.trim(), start, months: permanent ? undefined : Number(length), permanent, note });
      const g: Grant = r.data.data.grant;
      setDone(g.permanent
        ? `${g.user.name} now has a permanent badge.`
        : g.status === 'scheduled'
          ? `${g.user.name} gets the badge from ${date(g.startsAt)} to ${date(g.endsAt)}.`
          : `${g.user.name} is verified until ${date(g.endsAt)}. We emailed them.`);
      setEmail('');
      setNote('');
      setFound(undefined);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Give a badge" line="Enter the user’s email, choose the month and how long.">
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-2 max-w-[760px]">
        <label className="block md:col-span-2">
          <span className={cn('block text-[13px]', MUTED)}>User email</span>
          <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setDone(''); setError(''); }} placeholder="name@example.com" className={LINE_INPUT} autoComplete="off" />
          {validEmail && shown === null && <span className="mt-1.5 block text-[13px] text-red-600 dark:text-red-400">No MyArteLab account uses this email.</span>}
          {shown && (
            <span className="mt-1.5 block text-[14px]">
              <span className={cn('font-medium', INK)}>{shown.name}</span>
              <span className={MUTED}> · {shown.role} · {badgeLine(shown)}</span>
            </span>
          )}
        </label>
        <label className="block">
          <span className={cn('block text-[13px]', MUTED)}>Month</span>
          <Select ariaLabel="Month" value={permanent ? 'now' : start} onChange={setStart} options={months} />
        </label>
        <label className="block">
          <span className={cn('block text-[13px]', MUTED)}>How long</span>
          <Select ariaLabel="How long" value={length} onChange={setLength} options={LENGTHS} />
        </label>
        <label className="block md:col-span-2">
          <span className={cn('block text-[13px]', MUTED)}>Note <span className="font-normal">(optional)</span></span>
          <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="e.g. December giveaway winner" className={LINE_INPUT} />
        </label>
      </div>
      {error && <p role="alert" className="mt-4 text-[14px] text-red-600 dark:text-red-400">{error}</p>}
      {done && <p role="status" className="mt-4 text-[14px] text-emerald-700 dark:text-emerald-400">{done}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={blocked || busy}
        className="mt-6 h-[44px] px-6 rounded-[12px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {busy ? <Spinner size="sm" variant="white" /> : permanent ? 'Give permanent badge' : 'Give badge'}
      </button>
    </Section>
  );
}

interface Subscriber {
  id: string; name: string; email: string; role: string; plan: string; planLabel: string; price: number;
  autoRenew: boolean; status: 'renewing' | 'ending' | 'payment_due' | 'ended';
  since: string | null; endsAt: string | null; lastPaidAt: string | null; totalPaid: number; payments: number;
}
interface SubscribersData {
  subscribers: Subscriber[];
  counts: { active: number; byPlan: Record<string, number>; autoRenewOn: number; autoRenewOff: number; paymentDue: number; renewingIn7Days: number };
  revenue: { allTime: number; thisMonth: number; renewals: number };
  plans: Array<{ id: string; label: string; price: number; savePercent: number }>;
}
const SUB_STATUS: Record<Subscriber['status'], { label: string; tone: StatusTone }> = {
  renewing: { label: 'Auto-renew on', tone: 'done' },
  ending: { label: 'Auto-renew off', tone: 'waiting' },
  payment_due: { label: 'Payment due', tone: 'alert' },
  ended: { label: 'Ended', tone: 'stopped' }
};

/** Paid subscriptions: the plan each person is on, auto-renew, when it renews or ends, and what it earned. */
function PaidSubscribers({ go }: { go: Go }) {
  const [view, setView] = useState<'active' | 'ended' | 'all'>('active');
  const [plan, setPlan] = useState('');
  const state = useDash<SubscribersData>('/badges/subscribers', { view });
  const d = state.data;
  const rows = useMemo(() => (d ? d.subscribers.filter((r) => !plan || r.plan === plan) : []), [d, plan]);
  return (
    <>
      {d && (
        <TileGrid>
          <Tile label="Paid subscribers" value={num(d.counts.active)} sub={`${num(d.counts.autoRenewOn)} auto-renew on · ${num(d.counts.autoRenewOff)} off`} />
          {d.plans.map((p) => (
            <Tile key={p.id} label={`${p.label} plan`} value={num(d.counts.byPlan[p.id] || 0)} sub={`${p.price} USDC${p.savePercent ? ` · save ${p.savePercent}%` : ''}`} onClick={() => setPlan(plan === p.id ? '' : p.id)} />
          ))}
          <Tile label="Payment due" value={num(d.counts.paymentDue)} sub="renewal not paid yet" />
          <Tile label="Renewing in 7 days" value={num(d.counts.renewingIn7Days)} />
          <Tile label="Badge revenue this month" value={usdc(d.revenue.thisMonth)} />
          <Tile label="Badge revenue all time" value={usdc(d.revenue.allTime)} sub={`${num(d.revenue.renewals)} auto-renewals`} />
        </TileGrid>
      )}
      <div className="mt-10">
        <Section
          title="Paid subscriptions"
          line="Bought in the app. Payment due means the renewal didn't go through yet; the badge comes off if it isn't paid."
          right={
            <div className="flex flex-wrap items-center gap-2">
              {d && (
                <Select ariaLabel="Plan" value={plan} onChange={setPlan} options={[['', 'All plans'], ...d.plans.map((p) => [p.id, p.label] as [string, string])]} />
              )}
              <Segmented ariaLabel="Which subscriptions" value={view} onChange={setView} options={[['active', 'Active'], ['ended', 'Ended'], ['all', 'All']]} />
            </div>
          }
        >
          {state.error && !d ? <ErrorBox text={state.error} onRetry={state.reload} /> : !d ? <Loading line="Loading subscriptions…" /> : (
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              onRow={(r) => go(`users/${r.id}`)}
              empty={view === 'active' ? 'No paid badges right now.' : 'Nothing here yet.'}
              columns={[
                {
                  head: 'User',
                  className: 'min-w-[200px]',
                  cell: (r) => (
                    <span>
                      <span className={cn('block text-[14px] font-medium', INK)}>{r.name}</span>
                      <span className={cn('block text-[13px]', MUTED)}>{r.email} · {r.role === 'creator' ? 'Creator' : 'Client'}</span>
                    </span>
                  )
                },
                { head: 'Plan', cell: (r) => <span className="whitespace-nowrap">{r.planLabel} · {r.price} USDC</span> },
                { head: 'Status', cell: (r) => <StatusPill tone={SUB_STATUS[r.status].tone} label={SUB_STATUS[r.status].label} /> },
                { head: 'Renews / ends', cell: (r) => <span className="whitespace-nowrap">{r.endsAt ? date(r.endsAt) : '—'}</span> },
                { head: 'Since', cell: (r) => <span className="whitespace-nowrap">{r.since ? date(r.since) : '—'}</span> },
                { head: 'Paid in total', align: 'right', cell: (r) => <span className="whitespace-nowrap">{usdc(r.totalPaid)} <span className={MUTED}>({num(r.payments)})</span></span> }
              ]}
            />
          )}
        </Section>
      </div>
    </>
  );
}

export function BadgesPage({ go }: { go: Go }) {
  const [view, setView] = useState<'live' | 'ended' | 'all'>('live');
  const state = useDash<{ grants: Grant[]; counts: { active: number; scheduled: number; team: number; paid: number } }>('/badges', { view });
  const [cancelling, setCancelling] = useState('');
  const [error, setError] = useState('');
  const d = state.data;

  const cancel = async (g: Grant) => {
    if (!window.confirm(`Cancel ${g.user.name}’s ${g.permanent ? 'permanent badge' : 'badge'}? Their badge goes off now (a paid badge they had before comes back).`)) return;
    setCancelling(g.id);
    setError('');
    try {
      await dash.post(`/badges/${g.id}/cancel`);
      state.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setCancelling('');
    }
  };

  return (
    <>
      <PageTitle title="Verified badges" line="Paid plans bought in the app, plus giveaways and team badges." />
      <PaidSubscribers go={go} />
      <h2 className={cn('mt-14 mb-4 text-[20px] font-semibold', INK)}>Giveaways and team badges</h2>
      {d && (
        <TileGrid>
          <Tile label="Giveaways running" value={num(d.counts.active)} />
          <Tile label="Starting later" value={num(d.counts.scheduled)} />
          <Tile label="Team (permanent)" value={num(d.counts.team)} />
        </TileGrid>
      )}
      <div className="mt-10"><GiveBadge onDone={state.reload} /></div>
      <div className="mt-10">
        <Section
          title="Badges given"
          right={<Segmented ariaLabel="Which badges" value={view} onChange={setView} options={[['live', 'Running & upcoming'], ['ended', 'Ended & cancelled'], ['all', 'All']]} />}
        >
          {error && <p role="alert" className="mb-3 text-[14px] text-red-600 dark:text-red-400">{error}</p>}
          {state.error && !d ? <ErrorBox text={state.error} onRetry={state.reload} /> : !d ? <Loading line="Loading badges…" /> : (
            <Table
              rows={d.grants}
              rowKey={(g) => g.id}
              empty={view === 'live' ? 'No badges given right now.' : 'Nothing here yet.'}
              columns={[
                {
                  head: 'User',
                  className: 'min-w-[200px]',
                  cell: (g) => (
                    <button type="button" onClick={() => g.user.id && go(`users/${g.user.id}`)} className="text-left hover:text-[#9747FF] cursor-pointer">
                      <span className={cn('block text-[14px] font-medium', INK)}>{g.user.name}</span>
                      <span className={cn('block text-[13px]', MUTED)}>{g.user.email}</span>
                    </button>
                  )
                },
                { head: 'Badge', cell: (g) => <span className="whitespace-nowrap">{g.permanent ? 'Team · permanent' : `Giveaway · ${g.months} month${g.months === 1 ? '' : 's'}`}</span> },
                { head: 'Period', cell: (g) => <span className="whitespace-nowrap">{g.permanent ? `From ${date(g.startsAt)}` : `${date(g.startsAt)} – ${date(g.endsAt)}`}</span> },
                { head: 'Status', cell: (g) => <StatusPill tone={STATUS[g.status].tone} label={STATUS[g.status].label} /> },
                { head: 'Given by', cell: (g) => <span className={cn('text-[13px]', MUTED)} title={g.note || undefined}>{g.grantedBy}{g.note ? ` · ${g.note}` : ''}</span> },
                {
                  head: '',
                  align: 'right',
                  cell: (g) => (g.status === 'active' || g.status === 'scheduled') ? (
                    <button type="button" onClick={() => cancel(g)} disabled={cancelling === g.id} className="h-9 px-3 rounded-[10px] text-[14px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer disabled:opacity-50">
                      {cancelling === g.id ? 'Cancelling…' : 'Cancel'}
                    </button>
                  ) : g.cancelledAt ? <span className={cn('text-[12px] whitespace-nowrap', MUTED)}>by {g.cancelledBy}</span> : null
                }
              ]}
            />
          )}
        </Section>
      </div>
    </>
  );
}
