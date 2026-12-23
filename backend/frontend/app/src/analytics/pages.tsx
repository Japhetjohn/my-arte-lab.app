import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft } from 'iconsax-reactjs';
import { cn } from '@/lib/utils';
import { dash, useDash } from './api';
import { StatusPill } from '@/components/booking/BookingScreen';
import { ago, change, compact, date, dateTime, label, num, toneOf, usdc, usdcExact } from './format';
import {
  BarChart, Breakdown, Empty, ErrorBox, FilterRow, INK, KeyList, Loading, MUTED, PageTitle, Pager, Pill, SearchField, Section,
  Segmented, Select, StatusCounts, Table, Tile, TileGrid, type Point
} from './ui';
import { fillSeries } from './format';

export type Go = (hash: string) => void;

/** Page number that goes back to 1 whenever the filters (`key`) change. */
function usePageFor(key: string) {
  const [s, set] = useState({ key, page: 1 });
  const page = s.key === key ? s.page : 1;
  return [page, (p: number) => set({ key, page: p })] as const;
}

/** Waits a moment after typing before searching. */
function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

const Person = ({ name, email }: { name?: string; email?: string }) => (
  <span className="block min-w-0">
    <span className="block truncate font-medium">{name || '—'}</span>
    {email && <span className={cn('block truncate text-[13px]', MUTED)}>{email}</span>}
  </span>
);

function Guard<T>({ state, children }: { state: { data: T | null; error: string; loading: boolean; reload: () => void }; children: (d: T) => ReactNode }) {
  if (state.error && !state.data) return <ErrorBox text={state.error} onRetry={state.reload} />;
  if (!state.data) return <Loading />;
  return <>{children(state.data)}</>;
}

// ---------------- Overview ----------------

type Range = '7d' | '30d' | '90d' | '365d' | 'all';
const RANGE_OPTIONS: Array<[Range, string]> = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['365d', '12 months'], ['all', 'All time']];
const RANGE_PREV: Record<Range, string> = { '7d': 'vs previous 7 days', '30d': 'vs previous 30 days', '90d': 'vs previous 90 days', '365d': 'vs previous 12 months', all: '' };

interface Overview {
  range: Range; unit: 'day' | 'month';
  users: { total: number; creators: number; clients: number; admins: number; new: number; newPrev: number; active: number; verifiedCreators: number; emailVerified: number; founders: number };
  money: {
    revenue: number; revenuePrev: number; revenueBreakdown: { bookings: number; projects: number; verification: number };
    platformFeesSentOnChain: number; gmv: number; gmvPrev: number; payments: number; deposits: number; depositsCount: number;
    withdrawals: number; withdrawalsCount: number; refunds: number; refundsCount: number; networkFeesPaidByUsers: number;
    userBalances: number; escrowHeld: number; pendingWithdrawals: number; creatorEarnings: number;
  };
  bookings: { byStatus: Record<string, number>; byPayment: Record<string, number>; new: number; newPrev: number; disputesOpen: number };
  projects: { byStatus: Record<string, number> };
  audience: { countries: Record<string, number>; categories: Record<string, number>; signIn: Record<string, number>; onboarded: number };
  top: {
    creators: Array<{ id: string; name: string; email: string; earned: number; completed: number }>;
    clients: Array<{ id: string; name: string; email: string; spent: number; payments: number }>;
  };
  content: { posts: number; creatorsPosting: number; newPosts: number; views: number; messages: number; reviews: number; rating: number | null };
  ops: { settlements: Record<string, number>; withdrawals: Record<string, number>; funding: Record<string, number>; errors24h: number; transactionsNeedingReview: number };
  series: { signups: Point[]; gmv: Point[]; revenue: Point[]; bookings: Point[] };
}

export function OverviewPage({ go }: { go: Go }) {
  const [range, setRange] = useState<Range>('30d');
  const state = useDash<Overview>('/overview', { range });
  const sum = (p: Point[]) => p.reduce((s, x) => s + x.v, 0);
  return (
    <>
      <PageTitle title="Overview" line="Everything on MyArteLab at a glance." right={<Segmented ariaLabel="Time range" value={range} options={RANGE_OPTIONS} onChange={setRange} />} />
      <Guard state={state}>
        {(d) => {
          const prev = RANGE_PREV[range];
          const fill = (p: Point[]) => fillSeries(p, d.unit, range);
          const totalBookings = Object.values(d.bookings.byStatus).reduce((a, b) => a + b, 0);
          const attention = d.bookings.disputesOpen + d.ops.transactionsNeedingReview + (d.ops.settlements.failed || 0) + (d.ops.settlements.needs_review || 0) + d.ops.errors24h;
          return (
            <>
              {attention > 0 && (
                <button type="button" onClick={() => go('health')} className="w-full mb-6 text-left rounded-[16px] border border-red-300 dark:border-red-500/40 bg-red-50/60 dark:bg-red-500/[0.06] p-4 cursor-pointer hover:border-red-400">
                  <p className="text-[15px] font-semibold text-red-700 dark:text-red-400">{attention} {attention === 1 ? 'thing needs' : 'things need'} attention</p>
                  <p className={cn('text-[14px] mt-0.5', MUTED)}>
                    {[d.bookings.disputesOpen && `${d.bookings.disputesOpen} open dispute${d.bookings.disputesOpen === 1 ? '' : 's'}`,
                      (d.ops.settlements.failed || 0) + (d.ops.settlements.needs_review || 0) ? `${(d.ops.settlements.failed || 0) + (d.ops.settlements.needs_review || 0)} payout${(d.ops.settlements.failed || 0) + (d.ops.settlements.needs_review || 0) === 1 ? '' : 's'} on hold` : '',
                      d.ops.transactionsNeedingReview && `${d.ops.transactionsNeedingReview} transaction${d.ops.transactionsNeedingReview === 1 ? '' : 's'} to review`,
                      d.ops.errors24h && `${d.ops.errors24h} server error${d.ops.errors24h === 1 ? '' : 's'} today`].filter(Boolean).join(' · ')}. Open Health.
                  </p>
                </button>
              )}

              <Section title="Users">
                <TileGrid>
                  <Tile label="All users" value={num(d.users.total)} sub={`${plural(d.users.creators, 'creator')} · ${plural(d.users.clients, 'client')}`} onClick={() => go('users')} />
                  <Tile label="New users" value={num(d.users.new)} trend={prev ? change(d.users.new, d.users.newPrev) : undefined} sub={prev} onClick={() => go('users?filter=new')} />
                  <Tile label="Active users" value={num(d.users.active)} sub="Opened the app in this period" />
                  <Tile label="Verified creators" value={num(d.users.verifiedCreators)} sub={`${num(d.users.emailVerified)} emails confirmed`} />
                </TileGrid>
              </Section>

              <Section title="Who's on MyArteLab" line={`${num(d.audience.onboarded)} of ${num(d.users.total)} finished setting up their account`}>
                <div className="grid lg:grid-cols-3 gap-3">
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>Countries</p><Breakdown counts={d.audience.countries} /></div>
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>Creator categories</p><Breakdown counts={d.audience.categories} /></div>
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>How they sign in</p><Breakdown counts={d.audience.signIn} /></div>
                </div>
              </Section>

              <Section title="Money" line="Revenue is MyArteLab's 10% of released bookings and projects, plus verification fees.">
                <TileGrid>
                  <Tile label="Revenue" value={usdc(d.money.revenue)} trend={prev ? change(d.money.revenue, d.money.revenuePrev) : undefined} sub={prev} />
                  <Tile label="Paid by clients" value={usdc(d.money.gmv)} trend={prev ? change(d.money.gmv, d.money.gmvPrev) : undefined} sub={plural(d.money.payments, 'payment')} />
                  <Tile label="Held in escrow" value={usdc(d.money.escrowHeld)} sub="Right now" onClick={() => go('bookings?payment=paid')} />
                  <Tile label="In user wallets" value={usdc(d.money.userBalances)} sub="Right now" onClick={() => go('users?sort=balance')} />
                </TileGrid>
                <div className="grid lg:grid-cols-2 gap-3 mt-3">
                  <KeyList rows={[
                    ['Revenue from bookings', usdc(d.money.revenueBreakdown.bookings)],
                    ['Revenue from projects', usdc(d.money.revenueBreakdown.projects)],
                    ['Revenue from verification', usdc(d.money.revenueBreakdown.verification)],
                    ['Fees sent to the MyArteLab wallet', usdc(d.money.platformFeesSentOnChain)],
                    ['Creator earnings (all time)', usdc(d.money.creatorEarnings)]
                  ]} />
                  <KeyList rows={[
                    ['Added to wallets', `${usdc(d.money.deposits)} · ${num(d.money.depositsCount)}`],
                    ['Withdrawn', `${usdc(d.money.withdrawals)} · ${num(d.money.withdrawalsCount)}`],
                    ['Waiting to be withdrawn', usdc(d.money.pendingWithdrawals)],
                    ['Refunded to clients', `${usdc(d.money.refunds)} · ${num(d.money.refundsCount)}`],
                    ['Network fees paid by users', usdcExact(d.money.networkFeesPaidByUsers)]
                  ]} />
                </div>
              </Section>

              <Section title="Trends">
                <div className="grid md:grid-cols-2 gap-3">
                  <BarChart title="New users" points={fill(d.series.signups)} format={(v) => `${num(v)} new`} total={num(sum(d.series.signups))} />
                  <BarChart title="Revenue" points={fill(d.series.revenue)} format={usdc} total={usdc(sum(d.series.revenue))} />
                  <BarChart title="Paid by clients" points={fill(d.series.gmv)} format={usdc} total={usdc(sum(d.series.gmv))} />
                  <BarChart title="Bookings made" points={fill(d.series.bookings)} format={(v) => `${num(v)} bookings`} total={num(sum(d.series.bookings))} />
                </div>
              </Section>

              <Section title="Top creators and clients" line="All time.">
                <div className="grid lg:grid-cols-2 gap-3">
                  <Table rows={d.top.creators} rowKey={(r) => r.id} onRow={(r) => go(`users/${r.id}`)} empty="No creator has earned yet." columns={[
                    { head: 'Creator', cell: (r) => <Person name={r.name} email={r.email} />, className: 'min-w-[180px]' },
                    { head: 'Earned', cell: (r) => usdc(r.earned), align: 'right' },
                    { head: 'Completed', cell: (r) => num(r.completed), align: 'right' }
                  ]} />
                  <Table rows={d.top.clients} rowKey={(r) => r.id} onRow={(r) => go(`users/${r.id}`)} empty="No client has paid yet." columns={[
                    { head: 'Client', cell: (r) => <Person name={r.name} email={r.email} />, className: 'min-w-[180px]' },
                    { head: 'Paid', cell: (r) => usdc(r.spent), align: 'right' },
                    { head: 'Payments', cell: (r) => num(r.payments), align: 'right' }
                  ]} />
                </div>
              </Section>

              <Section title="Bookings" line={`${num(totalBookings)} in total · ${num(d.bookings.new)} made in this period`} right={<button type="button" onClick={() => go('bookings')} className="text-[14px] font-medium text-[#9747FF] hover:underline cursor-pointer">See all</button>}>
                <div className="grid lg:grid-cols-3 gap-3">
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>By status</p><StatusCounts counts={d.bookings.byStatus} /></div>
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>By payment</p><StatusCounts counts={d.bookings.byPayment} /></div>
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>Opportunities (projects)</p><StatusCounts counts={d.projects.byStatus} /></div>
                </div>
              </Section>

              <Section title="Content and engagement">
                <TileGrid>
                  <Tile onClick={() => go('content')} label="Posts" value={num(d.content.posts)} sub={`${num(d.content.newPosts)} new · ${plural(d.content.creatorsPosting, 'creator')} posting`} />
                  <Tile label="Post views" value={compact(d.content.views)} sub="In this period" />
                  <Tile label="Messages sent" value={compact(d.content.messages)} sub="In this period" />
                  <Tile label="Reviews" value={num(d.content.reviews)} sub={d.content.rating ? `${d.content.rating} average rating` : 'No ratings yet'} />
                </TileGrid>
              </Section>

              <Section title="Payouts and payments in progress">
                <div className="grid lg:grid-cols-3 gap-3">
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>Payouts to creators and MyArteLab</p><StatusCounts counts={d.ops.settlements} /></div>
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>Bank withdrawals</p><StatusCounts counts={d.ops.withdrawals} /></div>
                  <div><p className={cn('text-[14px] mb-2', MUTED)}>Bank deposits</p><StatusCounts counts={d.ops.funding} /></div>
                </div>
              </Section>
            </>
          );
        }}
      </Guard>
    </>
  );
}

// ---------------- Activity ----------------

interface ActivityEvent { kind: string; at: string; title: string; detail: string; userId?: string; bookingId?: string }
const KIND_LABEL: Record<string, string> = {
  signup: 'Sign-up', booking: 'Booking', payment: 'Payment', release: 'Released', dispute: 'Dispute', withdrawal: 'Withdrawal', deposit: 'Deposit', verification: 'Verification',
  project: 'Opportunity', application: 'Application', review: 'Review', post: 'Post'
};
const KIND_TONE: Record<string, string> = { signup: 'open', booking: 'pending', payment: 'paid', release: 'released', dispute: 'disputed', withdrawal: 'processing', deposit: 'completed', verification: 'completed', project: 'open', application: 'pending', review: 'completed', post: 'open' };

export function ActivityPage({ go }: { go: Go }) {
  const [kind, setKind] = useState('all');
  const state = useDash<{ events: ActivityEvent[] }>('/activity');
  return (
    <>
      <PageTitle title="Activity" line="Sign-ups, bookings, payments, disputes and withdrawals as they happen." right={
        <button type="button" onClick={state.reload} className="h-10 px-4 rounded-[10px] text-[14px] font-medium border border-[#d5d8dd] dark:border-[#2f3336] hover:bg-gray-50 dark:hover:bg-white/[0.04] cursor-pointer">Refresh</button>
      } />
      <FilterRow>
        <Select ariaLabel="Kind" value={kind} onChange={setKind} options={[['all', 'Everything'], ...Object.entries(KIND_LABEL)]} />
      </FilterRow>
      <Guard state={state}>
        {(d) => {
          const events = d.events.filter((e) => kind === 'all' || e.kind === kind);
          if (!events.length) return <Empty text="Nothing has happened yet." />;
          return (
            <ol className="divide-y divide-black/[0.05] dark:divide-[#2f3336]/60">
              {events.map((e, i) => (
                <li key={`${e.kind}-${e.at}-${i}`}>
                  <button
                    type="button"
                    onClick={() => (e.userId ? go(`users/${e.userId}`) : e.bookingId ? go(`bookings?q=${encodeURIComponent(e.bookingId)}`) : undefined)}
                    className="w-full flex items-start gap-3 py-3.5 text-left cursor-pointer hover:bg-black/[0.015] dark:hover:bg-white/[0.02] rounded-[10px] px-1"
                  >
                    <span className="shrink-0 w-[112px] pt-0.5"><StatusPill tone={toneOf(KIND_TONE[e.kind] || e.kind)} label={KIND_LABEL[e.kind] || label(e.kind)} /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-[15px] font-medium', INK)}>{e.title}</span>
                      <span className={cn('block text-[14px] truncate', MUTED)}>{e.detail}</span>
                    </span>
                    <span className={cn('shrink-0 text-[13px] whitespace-nowrap pt-0.5', MUTED)} title={dateTime(e.at)}>{ago(e.at)}</span>
                  </button>
                </li>
              ))}
            </ol>
          );
        }}
      </Guard>
    </>
  );
}

// ---------------- Users ----------------

interface UserRow {
  id: string; name: string; email: string; role: string; createdAt: string; lastActive: string | null; isVerified: boolean; isEmailVerified: boolean;
  isActive: boolean; isFounder: boolean; authProvider: string; country: string; posts: number; balance: number; escrow: number; pendingWithdrawal: number; earnings: number; completedBookings: number;
}

export function UsersPage({ go, initial }: { go: Go; initial: URLSearchParams }) {
  const [q, setQ] = useState(initial.get('q') || '');
  const [role, setRole] = useState(initial.get('role') || '');
  const [filter, setFilter] = useState(initial.get('filter') || '');
  const [sort, setSort] = useState(initial.get('sort') || 'newest');
  const dq = useDebounced(q);
  const [page, setPage] = usePageFor(JSON.stringify([dq, role, filter, sort]));
  const state = useDash<{ total: number; page: number; limit: number; users: UserRow[] }>('/users', { q: dq, role, filter, sort, page });
  return (
    <>
      <PageTitle title="Users" line={state.data ? `${num(state.data.total)} ${state.data.total === 1 ? 'user' : 'users'}` : 'Everyone on MyArteLab.'} />
      <FilterRow>
        <SearchField value={q} onChange={setQ} placeholder="Search name or email" />
        <Select ariaLabel="Role" value={role} onChange={setRole} options={[['', 'All roles'], ['creator', 'Creators'], ['client', 'Clients']]} />
        <Select ariaLabel="Filter" value={filter} onChange={setFilter} options={[['', 'Everyone'], ['new', 'Joined this week'], ['verified', 'Verified'], ['with_balance', 'Has a balance'], ['unverified_email', 'Email not confirmed']]} />
        <Select ariaLabel="Sort" value={sort} onChange={setSort} options={[['newest', 'Newest'], ['oldest', 'Oldest'], ['active', 'Recently active'], ['balance', 'Highest balance'], ['earnings', 'Highest earnings']]} />
      </FilterRow>
      <Guard state={state}>
        {(d) => (
          <>
            <Table
              rows={d.users}
              rowKey={(u) => u.id}
              onRow={(u) => go(`users/${u.id}`)}
              empty="No users match."
              columns={[
                { head: 'User', cell: (u) => <Person name={u.name} email={u.email} />, className: 'min-w-[220px]' },
                { head: 'Role', cell: (u) => <span className="whitespace-nowrap">{label(u.role)}{u.isVerified ? ' · Verified' : ''}{u.isFounder ? ' · Founder' : ''}</span> },
                { head: 'Joined', cell: (u) => <span className="whitespace-nowrap">{date(u.createdAt)}</span> },
                { head: 'Last active', cell: (u) => <span className="whitespace-nowrap">{ago(u.lastActive)}</span> },
                { head: 'Country', cell: (u) => u.country || '—' },
                { head: 'Posts', cell: (u) => num(u.posts), align: 'right' },
                { head: 'Balance', cell: (u) => usdc(u.balance), align: 'right' },
                { head: 'Escrow', cell: (u) => usdc(u.escrow), align: 'right' },
                { head: 'Earned', cell: (u) => usdc(u.earnings), align: 'right' }
              ]}
            />
            <Pager page={d.page} total={d.total} limit={d.limit} onPage={setPage} />
          </>
        )}
      </Guard>
    </>
  );
}

interface UserDetail {
  user: {
    id: string; name: string; email: string; role: string; bio?: string; phone?: string; createdAt: string; lastActive: string | null; lastLogin: string | null;
    isVerified: boolean; isEmailVerified: boolean; isActive: boolean; isFounder: boolean; authProvider: string; country: string; city: string;
    category?: string[] | string; slug?: string; rating?: { average?: number; count?: number }; verificationExpires: string | null; verificationPlan?: string | null; verificationAutoRenew?: boolean;
    posts: Array<{ id: string; title: string; createdAt: string; media: number; likes: number; comments: number; views: number }>; messagesSent: number; solanaAddress: string | null;
    isOnboarded: boolean; profileCompletion: number | null;
  };
  projects: Array<{ id: string; title: string; status: string; paymentStatus: string; budget: number; applicants: number; createdAt: string }>;
  applications: Array<{ id: string; project: string; status: string; amount: number; createdAt: string }>;
  reviews: { given: number; received: Array<{ id: string; rating: number; comment?: string; by: string; createdAt: string }> };
  wallet: { balance: number; escrow: number; pendingWithdrawal: number; earnings: number; ledgerBalance: number; ledgerCredits: number; ledgerDebits: number; matchesLedger: boolean };
  bookings: Array<{ id: string; bookingId: string; title: string; amount: number; networkFee: number; platformFee: number; status: string; paymentStatus: string; createdAt: string; side: string; other: string }>;
  transactions: Array<{ _id: string; transactionId: string; type: string; amount: number; networkFee?: number; status: string; description?: string; createdAt: string }>;
  withdrawals: Array<{ _id: string; reference: string; amountUsdc: number; networkFeeUsdc?: number; destinationAmount?: number; destinationCurrency?: string; status: string; failureReason?: string; createdAt: string }>;
  deposits: Array<{ _id: string; reference: string; fiatAmount?: number; fiatCurrency?: string; quotedUsdcAmount?: number; status: string; isCredited?: boolean; createdAt: string }>;
  settlements: Array<{ _id: string; kind: string; amount: number; creatorAmount: number; platformFee: number; status: string; lastError?: string; createdAt: string }>;
}

export function UserDetailPage({ id, go }: { id: string; go: Go }) {
  const state = useDash<UserDetail>(`/users/${id}`);
  return (
    <>
      <button type="button" onClick={() => go('users')} className={cn('-ml-2 mb-4 inline-flex items-center gap-2 h-10 px-2 rounded-[10px] text-[15px] cursor-pointer hover:bg-black/[0.04] dark:hover:bg-white/[0.06]', INK)}>
        <ArrowLeft size={20} color="currentColor" /> Users
      </button>
      <Guard state={state}>
        {(d) => {
          const u = d.user;
          const w = d.wallet;
          return (
            <>
              <PageTitle title={u.name} line={`${u.email} · ${label(u.role)} · joined ${date(u.createdAt)}`} />
              {!w.matchesLedger && (
                <div className="mb-6 rounded-[16px] border border-red-300 dark:border-red-500/40 bg-red-50/60 dark:bg-red-500/[0.06] p-4">
                  <p className="text-[15px] font-semibold text-red-700 dark:text-red-400">Balance doesn't match the transaction history</p>
                  <p className={cn('text-[14px] mt-0.5', MUTED)}>
                    Wallet shows {usdc(w.balance)}; the completed transactions add up to {usdc(w.ledgerBalance)} (difference {usdc(w.balance - w.ledgerBalance)}).
                  </p>
                </div>
              )}
              <TileGrid>
                <Tile label="Balance" value={usdc(w.balance)} sub={`History adds up to ${usdc(w.ledgerBalance)}`} />
                <Tile label="In escrow" value={usdc(w.escrow)} />
                <Tile label="Withdrawal in progress" value={usdc(w.pendingWithdrawal)} />
                <Tile label="Earned" value={usdc(w.earnings)} />
              </TileGrid>
              <div className="grid lg:grid-cols-2 gap-3 mt-3">
                <KeyList rows={[
                  ['Status', u.isActive ? 'Active' : 'Deactivated'],
                  ['Account set up', `${u.isOnboarded ? 'Yes' : 'Not finished'}${u.profileCompletion != null ? ` · profile ${u.profileCompletion}% complete` : ''}`],
                  ['Email confirmed', u.isEmailVerified ? 'Yes' : 'No'],
                  ['Verified badge', u.isVerified ? `Yes${u.verificationExpires ? `, until ${date(u.verificationExpires)}` : ''}` : 'No'],
                  ...(u.isVerified && u.verificationPlan ? [['Badge plan', `${({ monthly: '1 month', half_year: '6 months', yearly: '1 year', grant: 'Gifted' } as Record<string, string>)[u.verificationPlan] || u.verificationPlan}${u.verificationPlan !== 'grant' ? ` · auto-renew ${u.verificationAutoRenew ? 'on' : 'off'}` : ''}`] as [string, string]] : []),
                  ['Signs in with', label(u.authProvider)],
                  ['Last active', ago(u.lastActive)],
                  ['Last sign-in', ago(u.lastLogin)]
                ]} />
                <KeyList rows={[
                  ['Location', [u.city, u.country].filter(Boolean).join(', ') || '—'],
                  ['Phone', u.phone || '—'],
                  ['Category', Array.isArray(u.category) ? u.category.join(', ') || '—' : u.category || '—'],
                  ['Rating', u.rating?.count ? `${u.rating.average} (${u.rating.count})` : '—'],
                  ['Posts · messages sent', `${num(u.posts.length)} · ${num(u.messagesSent)}`],
                  ['Reviews received · given', `${num(d.reviews.received.length)} · ${num(d.reviews.given)}`],
                  ['Solana wallet', u.solanaAddress ? <span className="font-mono text-[13px] break-all">{u.solanaAddress}</span> : '—']
                ]} />
              </div>
              {u.slug && (
                <p className="mt-3 text-[14px]"><a href={`/creator/${u.slug}`} target="_blank" rel="noopener noreferrer" className="font-medium text-[#9747FF] hover:underline">Open public profile</a></p>
              )}

              <Section title="Bookings">
                <Table rows={d.bookings} rowKey={(b) => b.id} empty="No bookings." onRow={(b) => go(`bookings?q=${encodeURIComponent(b.bookingId)}`)} columns={[
                  { head: 'Booking', cell: (b) => <Person name={b.title} email={b.bookingId} />, className: 'min-w-[200px]' },
                  { head: 'As', cell: (b) => label(b.side) },
                  { head: 'With', cell: (b) => b.other },
                  { head: 'Status', cell: (b) => <Pill status={b.status} /> },
                  { head: 'Payment', cell: (b) => <Pill status={b.paymentStatus} /> },
                  { head: 'Amount', cell: (b) => usdc(b.amount), align: 'right' },
                  { head: 'Made', cell: (b) => <span className="whitespace-nowrap">{date(b.createdAt)}</span> }
                ]} />
              </Section>

              <Section title="Transactions" line={`Credits ${usdc(w.ledgerCredits)} · debits ${usdc(w.ledgerDebits)} (completed only)`}>
                <Table rows={d.transactions} rowKey={(t) => t._id} empty="No transactions." columns={[
                  { head: 'Type', cell: (t) => <Person name={label(t.type)} email={t.description} />, className: 'min-w-[220px]' },
                  { head: 'Status', cell: (t) => <Pill status={t.status} /> },
                  { head: 'Amount', cell: (t) => usdcExact(t.amount), align: 'right' },
                  { head: 'Network fee', cell: (t) => (t.networkFee ? usdcExact(t.networkFee) : '—'), align: 'right' },
                  { head: 'When', cell: (t) => <span className="whitespace-nowrap">{dateTime(t.createdAt)}</span> },
                  { head: 'Reference', cell: (t) => <span className="font-mono text-[12px]">{t.transactionId}</span> }
                ]} />
              </Section>

              <Section title="Withdrawals to bank">
                <Table rows={d.withdrawals} rowKey={(x) => x._id} empty="No bank withdrawals." columns={[
                  { head: 'Reference', cell: (x) => <span className="font-mono text-[12px]">{x.reference}</span> },
                  { head: 'Status', cell: (x) => <Pill status={x.status} /> },
                  { head: 'Amount', cell: (x) => usdcExact(x.amountUsdc), align: 'right' },
                  { head: 'Network fee', cell: (x) => (x.networkFeeUsdc ? usdcExact(x.networkFeeUsdc) : '—'), align: 'right' },
                  { head: 'Paid out', cell: (x) => (x.destinationAmount ? `${num(x.destinationAmount)} ${x.destinationCurrency || ''}` : '—'), align: 'right' },
                  { head: 'When', cell: (x) => <span className="whitespace-nowrap">{dateTime(x.createdAt)}</span> },
                  { head: 'Reason', cell: (x) => x.failureReason || '' }
                ]} />
              </Section>

              <Section title="Deposits from bank">
                <Table rows={d.deposits} rowKey={(x) => x._id} empty="No bank deposits." columns={[
                  { head: 'Reference', cell: (x) => <span className="font-mono text-[12px]">{x.reference}</span> },
                  { head: 'Status', cell: (x) => <Pill status={x.status} /> },
                  { head: 'Paid', cell: (x) => (x.fiatAmount ? `${num(x.fiatAmount)} ${x.fiatCurrency || ''}` : '—'), align: 'right' },
                  { head: 'USDC', cell: (x) => usdc(x.quotedUsdcAmount), align: 'right' },
                  { head: 'Credited', cell: (x) => (x.isCredited ? 'Yes' : 'No') },
                  { head: 'When', cell: (x) => <span className="whitespace-nowrap">{dateTime(x.createdAt)}</span> }
                ]} />
              </Section>

              <Section title="Payouts">
                <Table rows={d.settlements} rowKey={(x) => x._id} empty="No payouts." columns={[
                  { head: 'For', cell: (x) => label(x.kind) },
                  { head: 'Status', cell: (x) => <Pill status={x.status} /> },
                  { head: 'Amount', cell: (x) => usdc(x.amount), align: 'right' },
                  { head: 'To creator', cell: (x) => usdc(x.creatorAmount), align: 'right' },
                  { head: 'MyArteLab fee', cell: (x) => usdc(x.platformFee), align: 'right' },
                  { head: 'When', cell: (x) => <span className="whitespace-nowrap">{dateTime(x.createdAt)}</span> },
                  { head: 'Last error', cell: (x) => <span className="text-[13px]">{x.lastError || ''}</span> }
                ]} />
              </Section>

              <Section title="Opportunities posted">
                <Table rows={d.projects} rowKey={(p) => p.id} empty="None posted." columns={[
                  { head: 'Title', cell: (p) => p.title, className: 'min-w-[200px]' },
                  { head: 'Status', cell: (p) => <Pill status={p.status} /> },
                  { head: 'Payment', cell: (p) => <Pill status={p.paymentStatus} /> },
                  { head: 'Budget', cell: (p) => usdc(p.budget), align: 'right' },
                  { head: 'Applicants', cell: (p) => num(p.applicants), align: 'right' },
                  { head: 'Posted', cell: (p) => <span className="whitespace-nowrap">{date(p.createdAt)}</span> }
                ]} />
              </Section>

              <Section title="Applications sent">
                <Table rows={d.applications} rowKey={(a) => a.id} empty="No applications." columns={[
                  { head: 'Opportunity', cell: (a) => a.project, className: 'min-w-[200px]' },
                  { head: 'Status', cell: (a) => <Pill status={a.status} /> },
                  { head: 'Proposed', cell: (a) => usdc(a.amount), align: 'right' },
                  { head: 'Sent', cell: (a) => <span className="whitespace-nowrap">{date(a.createdAt)}</span> }
                ]} />
              </Section>

              <Section title="Posts">
                <Table rows={u.posts} rowKey={(p, i) => `${p.id || p.createdAt}-${i}`} empty="No posts." columns={[
                  { head: 'Title', cell: (p) => p.title || 'Untitled', className: 'min-w-[200px]' },
                  { head: 'Photos and videos', cell: (p) => num(p.media), align: 'right' },
                  { head: 'Views', cell: (p) => num(p.views), align: 'right' },
                  { head: 'Likes', cell: (p) => num(p.likes), align: 'right' },
                  { head: 'Comments', cell: (p) => num(p.comments), align: 'right' },
                  { head: 'Posted', cell: (p) => <span className="whitespace-nowrap">{date(p.createdAt)}</span> }
                ]} />
              </Section>

              <Section title="Reviews received">
                <Table rows={d.reviews.received} rowKey={(r) => r.id} empty="No reviews yet." columns={[
                  { head: 'From', cell: (r) => r.by },
                  { head: 'Rating', cell: (r) => `${r.rating} / 5`, align: 'right' },
                  { head: 'Comment', cell: (r) => <span className="text-[14px]">{r.comment || '—'}</span>, className: 'min-w-[220px]' },
                  { head: 'When', cell: (r) => <span className="whitespace-nowrap">{date(r.createdAt)}</span> }
                ]} />
              </Section>
            </>
          );
        }}
      </Guard>
    </>
  );
}

// ---------------- Bookings ----------------

interface BookingRow {
  id: string; bookingId: string; title: string; category: string; amount: number; networkFee: number; platformFee: number; creatorAmount: number; status: string; paymentStatus: string;
  client: { id: string; name: string; email: string }; creator: { id: string; name: string; email: string }; createdAt: string; dueAt: string; releasedAt?: string; disputeReason?: string;
}

const BOOKING_STATUSES: Array<[string, string]> = [['', 'All statuses'], ['pending', 'Waiting for creator'], ['awaiting_payment', 'Waiting for payment'], ['confirmed', 'Paid'], ['in_progress', 'In progress'], ['delivered', 'Delivered'], ['completed', 'Completed'], ['disputed', 'Disputed'], ['cancelled', 'Cancelled']];

export function BookingsPage({ go, initial }: { go: Go; initial: URLSearchParams }) {
  const [q, setQ] = useState(initial.get('q') || '');
  const [status, setStatus] = useState(initial.get('status') || '');
  const [payment, setPayment] = useState(initial.get('payment') || '');
  const dq = useDebounced(q);
  const [page, setPage] = usePageFor(JSON.stringify([dq, status, payment]));
  const state = useDash<{ total: number; page: number; limit: number; sumAmount: number; sumFees: number; bookings: BookingRow[] }>('/bookings', { q: dq, status, payment, page });
  return (
    <>
      <PageTitle title="Bookings" line={state.data ? `${plural(state.data.total, 'booking')} · ${usdc(state.data.sumAmount)} in value · ${usdc(state.data.sumFees)} in MyArteLab fees` : 'Every booking between clients and creators.'} />
      <FilterRow>
        <SearchField value={q} onChange={setQ} placeholder="Search booking ID or title" />
        <Select ariaLabel="Status" value={status} onChange={setStatus} options={BOOKING_STATUSES} />
        <Select ariaLabel="Payment" value={payment} onChange={setPayment} options={[['', 'Any payment'], ['pending', 'Not paid'], ['paid', 'In escrow'], ['released', 'Released'], ['refunded', 'Refunded'], ['failed', 'Failed']]} />
      </FilterRow>
      <Guard state={state}>
        {(d) => (
          <>
            <Table rows={d.bookings} rowKey={(b) => b.id} empty="No bookings match." columns={[
              { head: 'Booking', cell: (b) => <Person name={b.title} email={`${b.bookingId}${b.disputeReason ? ` · ${b.disputeReason}` : ''}`} />, className: 'min-w-[220px]' },
              { head: 'Client', cell: (b) => <button type="button" className="text-left hover:text-[#9747FF] cursor-pointer" onClick={() => b.client.id && go(`users/${b.client.id}`)}><Person name={b.client.name} /></button> },
              { head: 'Creator', cell: (b) => <button type="button" className="text-left hover:text-[#9747FF] cursor-pointer" onClick={() => b.creator.id && go(`users/${b.creator.id}`)}><Person name={b.creator.name} /></button> },
              { head: 'Status', cell: (b) => <Pill status={b.status} /> },
              { head: 'Payment', cell: (b) => <Pill status={b.paymentStatus} /> },
              { head: 'Price', cell: (b) => usdc(b.amount), align: 'right' },
              { head: 'Fee (10%)', cell: (b) => usdc(b.platformFee), align: 'right' },
              { head: 'Network fee', cell: (b) => (b.networkFee ? usdcExact(b.networkFee) : '—'), align: 'right' },
              { head: 'Made', cell: (b) => <span className="whitespace-nowrap">{date(b.createdAt)}</span> },
              { head: 'Due', cell: (b) => <span className="whitespace-nowrap">{date(b.dueAt)}</span> }
            ]} />
            <Pager page={d.page} total={d.total} limit={d.limit} onPage={setPage} />
          </>
        )}
      </Guard>
    </>
  );
}

// ---------------- Money ----------------

type MoneyTab = 'transactions' | 'withdrawals' | 'deposits' | 'settlements';
const TX_TYPES: Array<[string, string]> = [['', 'All types'], ['deposit', 'Deposits'], ['payment', 'Payments into escrow'], ['earning', 'Creator earnings'], ['refund', 'Refunds'], ['withdrawal', 'Withdrawals'], ['verification', 'Verification'], ['transfer_in', 'Transfers in'], ['transfer_out', 'Transfers out'], ['network_fee', 'Network fee (old rows)'], ['adjustment', 'Balance corrections']];
const TX_STATUS: Array<[string, string]> = [['', 'Any status'], ['completed', 'Completed'], ['pending', 'Pending'], ['processing', 'Processing'], ['failed', 'Failed']];

export function MoneyPage({ go, initial }: { go: Go; initial: URLSearchParams }) {
  const [tab, setTab] = useState<MoneyTab>((initial.get('tab') as MoneyTab) || 'transactions');
  return (
    <>
      <PageTitle title="Money" line="Every movement of USDC on MyArteLab." right={
        <Segmented ariaLabel="Money view" value={tab} onChange={setTab} options={[['transactions', 'Transactions'], ['withdrawals', 'Withdrawals'], ['deposits', 'Deposits'], ['settlements', 'Payouts']]} />
      } />
      {tab === 'transactions' && <Transactions go={go} initial={initial} />}
      {tab === 'withdrawals' && <Withdrawals go={go} />}
      {tab === 'deposits' && <Deposits go={go} />}
      {tab === 'settlements' && <Settlements go={go} />}
    </>
  );
}

interface TxRow { id: string; transactionId: string; type: string; amount: number; networkFee: number; status: string; description?: string; createdAt: string; needsReview: boolean; reviewReason?: string; user: { id: string; name: string; email: string } }

function Transactions({ go, initial }: { go: Go; initial: URLSearchParams }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState(initial.get('type') || '');
  const [status, setStatus] = useState('');
  const [review, setReview] = useState(initial.get('review') || '');
  const dq = useDebounced(q);
  const [page, setPage] = usePageFor(JSON.stringify([dq, type, status, review]));
  const state = useDash<{ total: number; page: number; limit: number; sumAmount: number; sumNetworkFees: number; transactions: TxRow[] }>('/transactions', { q: dq, type, status, review, page });
  return (
    <>
      <FilterRow>
        <SearchField value={q} onChange={setQ} placeholder="Search transaction ID or reference" />
        <Select ariaLabel="Type" value={type} onChange={setType} options={TX_TYPES} />
        <Select ariaLabel="Status" value={status} onChange={setStatus} options={TX_STATUS} />
        <Select ariaLabel="Review" value={review} onChange={setReview} options={[['', 'All'], ['1', 'Needs review']]} />
      </FilterRow>
      <Guard state={state}>
        {(d) => (
          <>
            <p className={cn('text-[14px] mb-3', MUTED)}>{plural(d.total, 'transaction')} · {usdc(d.sumAmount)} · network fees {usdcExact(d.sumNetworkFees)}</p>
            <Table rows={d.transactions} rowKey={(t) => t.id} onRow={(t) => t.user.id && go(`users/${t.user.id}`)} empty="No transactions match." columns={[
              { head: 'User', cell: (t) => <Person name={t.user.name} email={t.user.email} />, className: 'min-w-[200px]' },
              { head: 'Type', cell: (t) => <Person name={label(t.type)} email={t.needsReview ? `Needs review: ${t.reviewReason || ''}` : t.description} />, className: 'min-w-[200px]' },
              { head: 'Status', cell: (t) => <Pill status={t.status} /> },
              { head: 'Amount', cell: (t) => usdcExact(t.amount), align: 'right' },
              { head: 'Network fee', cell: (t) => (t.networkFee ? usdcExact(t.networkFee) : '—'), align: 'right' },
              { head: 'When', cell: (t) => <span className="whitespace-nowrap">{dateTime(t.createdAt)}</span> },
              { head: 'ID', cell: (t) => <span className="font-mono text-[12px]">{t.transactionId}</span> }
            ]} />
            <Pager page={d.page} total={d.total} limit={d.limit} onPage={setPage} />
          </>
        )}
      </Guard>
    </>
  );
}

interface WdRow { id: string; kind: string; reference: string; amount: number; networkFee: number; payout: string; destination: string; status: string; providerStatus?: string; failureReason?: string; createdAt: string; user: { id: string; name: string; email: string } }

function Withdrawals({ go }: { go: Go }) {
  const [status, setStatus] = useState('');
  const state = useDash<{ withdrawals: WdRow[] }>('/withdrawals', { status });
  return (
    <>
      <FilterRow>
        <Select ariaLabel="Status" value={status} onChange={setStatus} options={[['', 'Any status'], ['processing', 'Processing'], ['reserved', 'Reserved'], ['completed', 'Completed'], ['failed', 'Failed'], ['reversed', 'Reversed']]} />
      </FilterRow>
      <Guard state={state}>
        {(d) => (
          <Table rows={d.withdrawals} rowKey={(w) => w.id} onRow={(w) => w.user.id && go(`users/${w.user.id}`)} empty="No withdrawals." columns={[
            { head: 'User', cell: (w) => <Person name={w.user.name} email={w.user.email} />, className: 'min-w-[200px]' },
            { head: 'To', cell: (w) => <Person name={w.kind === 'bank' ? 'Bank' : 'Solana wallet'} email={w.destination} /> },
            { head: 'Status', cell: (w) => <Pill status={w.status} /> },
            { head: 'Amount', cell: (w) => usdcExact(w.amount), align: 'right' },
            { head: 'Network fee', cell: (w) => (w.networkFee ? usdcExact(w.networkFee) : '—'), align: 'right' },
            { head: 'Paid out', cell: (w) => w.payout || '—', align: 'right' },
            { head: 'When', cell: (w) => <span className="whitespace-nowrap">{dateTime(w.createdAt)}</span> },
            { head: 'Reason', cell: (w) => <span className="text-[13px]">{w.failureReason || ''}</span> }
          ]} />
        )}
      </Guard>
    </>
  );
}

interface DepRow { id: string; kind: string; reference: string; amount: number; paid: string; status: string; credited: boolean; note?: string; createdAt: string; user: { id: string; name: string; email: string } }

function Deposits({ go }: { go: Go }) {
  const state = useDash<{ deposits: DepRow[] }>('/deposits');
  return (
    <Guard state={state}>
      {(d) => (
        <Table rows={d.deposits} rowKey={(x) => x.id} onRow={(x) => x.user.id && go(`users/${x.user.id}`)} empty="No deposits." columns={[
          { head: 'User', cell: (x) => <Person name={x.user.name} email={x.user.email} />, className: 'min-w-[200px]' },
          { head: 'From', cell: (x) => (x.kind === 'bank' ? 'Bank transfer' : 'Solana') },
          { head: 'Status', cell: (x) => <Pill status={x.status} /> },
          { head: 'Paid', cell: (x) => x.paid || '—', align: 'right' },
          { head: 'USDC', cell: (x) => usdcExact(x.amount), align: 'right' },
          { head: 'Credited', cell: (x) => (x.credited ? 'Yes' : 'No') },
          { head: 'When', cell: (x) => <span className="whitespace-nowrap">{dateTime(x.createdAt)}</span> }
        ]} />
      )}
    </Guard>
  );
}

interface SetRow { id: string; kind: string; amount: number; creatorAmount: number; platformFee: number; networkFee: number; status: string; attempts: number; lastError?: string; createdAt: string; creatorHash: string | null; feeHash: string | null; client: { id: string; name: string }; creator: { id: string; name: string } }

function Settlements({ go }: { go: Go }) {
  const [status, setStatus] = useState('');
  const state = useDash<{ settlements: SetRow[] }>('/settlements', { status });
  const tx = (h: string | null) => (h ? <a href={`https://solscan.io/tx/${h}`} target="_blank" rel="noopener noreferrer" className="text-[#9747FF] hover:underline" onClick={(e) => e.stopPropagation()}>View</a> : '—');
  return (
    <>
      <p className={cn('text-[14px] mb-3', MUTED)}>When work is approved, the creator's share and MyArteLab's 10% are sent on Solana. Each row is one release.</p>
      <FilterRow>
        <Select ariaLabel="Status" value={status} onChange={setStatus} options={[['', 'Any status'], ['pending', 'Pending'], ['processing', 'Processing'], ['creator_sent', 'Creator paid, fee pending'], ['completed', 'Completed'], ['failed', 'Failed'], ['needs_review', 'Needs review']]} />
      </FilterRow>
      <Guard state={state}>
        {(d) => (
          <Table rows={d.settlements} rowKey={(s) => s.id} onRow={(s) => s.creator.id && go(`users/${s.creator.id}`)} empty="No payouts yet." columns={[
            { head: 'For', cell: (s) => label(s.kind) },
            { head: 'Creator', cell: (s) => s.creator.name },
            { head: 'Client', cell: (s) => s.client.name },
            { head: 'Status', cell: (s) => <Pill status={s.status} /> },
            { head: 'To creator', cell: (s) => usdc(s.creatorAmount), align: 'right' },
            { head: 'MyArteLab fee', cell: (s) => usdc(s.platformFee), align: 'right' },
            { head: 'Creator tx', cell: (s) => tx(s.creatorHash) },
            { head: 'Fee tx', cell: (s) => tx(s.feeHash) },
            { head: 'When', cell: (s) => <span className="whitespace-nowrap">{dateTime(s.createdAt)}</span> },
            { head: 'Last error', cell: (s) => <span className="text-[13px]">{s.lastError || ''}{s.attempts > 1 ? ` (${s.attempts} tries)` : ''}</span> }
          ]} />
        )}
      </Guard>
    </>
  );
}

// ---------------- Health ----------------

interface Health {
  balanceMismatches: Array<{ id: string; name: string; email: string; stored: number; ledger: number; difference: number }>;
  escrowMismatches: Array<{ id: string; name: string; email: string; stored: number; expected: number; difference: number }>;
  negativeBalances: Array<{ id: string; name: string; email: string; balance: number; escrow: number; pendingWithdrawal: number }>;
  settlements: Array<{ id: string; kind: string; amount: number; platformFee: number; status: string; attempts: number; lastError?: string; createdAt: string; client: string }>;
  withdrawalsStuck: Array<{ id: string; reference: string; amount: number; status: string; providerStatus?: string; createdAt: string; user: { id: string; name: string; email: string } }>;
  depositsNotCredited: Array<{ id: string; reference: string; amount: number; createdAt: string; user: { id: string; name: string; email: string } }>;
  transactionsNeedingReview: Array<{ id: string; transactionId: string; type: string; amount: number; status: string; reason?: string; createdAt: string; user: { id: string; name: string; email: string } }>;
  disputes: Array<{ id: string; bookingId: string; title: string; amount: number; reason?: string; at: string; client: string; creator: string }>;
  errors: Array<{ id: string; message: string; method?: string; path?: string; statusCode?: number; count: number; firstAt: string; lastAt: string; stack?: string }>;
}

function Count({ n }: { n: number }) {
  return (
    <span className={cn('ml-2 inline-flex min-w-[24px] h-6 px-2 rounded-full text-[13px] font-semibold items-center justify-center align-middle', n ? 'bg-red-500/10 text-red-600 dark:text-red-400' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400')}>
      {n ? n : 'OK'}
    </span>
  );
}

export function HealthPage({ go }: { go: Go }) {
  const state = useDash<Health>('/health');
  const [openErr, setOpenErr] = useState<string | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  return (
    <>
      <PageTitle title="Health" line="Checks that the money adds up, plus anything stuck or failing." right={
        <button type="button" onClick={state.reload} className="h-10 px-4 rounded-[10px] text-[14px] font-medium border border-[#d5d8dd] dark:border-[#2f3336] hover:bg-gray-50 dark:hover:bg-white/[0.04] cursor-pointer">Run checks again</button>
      } />
      <Guard state={state}>
        {(d) => (
          <>
            <Section title="Balances vs transaction history" line="A wallet balance should equal its completed transactions (credits minus debits and network fees)." right={<Count n={d.balanceMismatches.length} />}>
              <div className="mt-3">
                <Table rows={d.balanceMismatches} rowKey={(r) => r.id} onRow={(r) => go(`users/${r.id}`)} empty="Every balance matches its history." columns={[
                  { head: 'User', cell: (r) => <Person name={r.name} email={r.email} />, className: 'min-w-[200px]' },
                  { head: 'Wallet shows', cell: (r) => usdcExact(r.stored), align: 'right' },
                  { head: 'History adds up to', cell: (r) => usdcExact(r.ledger), align: 'right' },
                  { head: 'Difference', cell: (r) => <span className={r.difference > 0 ? 'text-red-600 dark:text-red-400' : ''}>{r.difference > 0 ? '+' : ''}{usdcExact(r.difference)}</span>, align: 'right' }
                ]} />
              </div>
            </Section>

            <Section title="Escrow vs paid bookings" line="Money held in escrow should equal the paid bookings and projects still in progress (price plus network fee)." right={<Count n={d.escrowMismatches.length} />}>
              <div className="mt-3">
                <Table rows={d.escrowMismatches} rowKey={(r) => r.id} onRow={(r) => go(`users/${r.id}`)} empty="All escrow matches its bookings." columns={[
                  { head: 'Client', cell: (r) => <Person name={r.name} email={r.email} />, className: 'min-w-[200px]' },
                  { head: 'Escrow shows', cell: (r) => usdcExact(r.stored), align: 'right' },
                  { head: 'Bookings need', cell: (r) => usdcExact(r.expected), align: 'right' },
                  { head: 'Difference', cell: (r) => usdcExact(r.difference), align: 'right' }
                ]} />
              </div>
            </Section>

            <Section title="Open disputes" right={<Count n={d.disputes.length} />}>
              <div className="mt-3">
                <Table rows={d.disputes} rowKey={(r) => r.id} onRow={(r) => go(`bookings?q=${encodeURIComponent(r.bookingId)}`)} empty="No open disputes." columns={[
                  { head: 'Booking', cell: (r) => <Person name={r.title} email={r.bookingId} />, className: 'min-w-[200px]' },
                  { head: 'Client', cell: (r) => r.client },
                  { head: 'Creator', cell: (r) => r.creator },
                  { head: 'Reason', cell: (r) => r.reason || '—' },
                  { head: 'Amount', cell: (r) => usdc(r.amount), align: 'right' },
                  { head: 'Opened', cell: (r) => <span className="whitespace-nowrap">{ago(r.at)}</span> }
                ]} />
              </div>
            </Section>

            <Section title="Payouts on hold" line="Failed, needing review, or still not sent after a day." right={<Count n={d.settlements.length} />}>
              <div className="mt-3">
                <Table rows={d.settlements} rowKey={(r) => r.id} empty="Every payout went through." columns={[
                  { head: 'For', cell: (r) => label(r.kind) },
                  { head: 'Client', cell: (r) => r.client },
                  { head: 'Status', cell: (r) => <Pill status={r.status} /> },
                  { head: 'Amount', cell: (r) => usdc(r.amount), align: 'right' },
                  { head: 'Tries', cell: (r) => num(r.attempts), align: 'right' },
                  { head: 'Last error', cell: (r) => <span className="text-[13px]">{r.lastError || '—'}</span> },
                  { head: 'Since', cell: (r) => <span className="whitespace-nowrap">{ago(r.createdAt)}</span> }
                ]} />
              </div>
            </Section>

            <Section title="Withdrawals stuck for over a day" right={<Count n={d.withdrawalsStuck.length} />}>
              <div className="mt-3">
                <Table rows={d.withdrawalsStuck} rowKey={(r) => r.id} onRow={(r) => r.user.id && go(`users/${r.user.id}`)} empty="No stuck withdrawals." columns={[
                  { head: 'User', cell: (r) => <Person name={r.user.name} email={r.user.email} />, className: 'min-w-[200px]' },
                  { head: 'Status', cell: (r) => <Pill status={r.status} /> },
                  { head: 'Provider says', cell: (r) => r.providerStatus || '—' },
                  { head: 'Amount', cell: (r) => usdc(r.amount), align: 'right' },
                  { head: 'Since', cell: (r) => <span className="whitespace-nowrap">{ago(r.createdAt)}</span> }
                ]} />
              </div>
            </Section>

            <Section title="Deposits completed but not credited" right={<Count n={d.depositsNotCredited.length} />}>
              <div className="mt-3">
                <Table rows={d.depositsNotCredited} rowKey={(r) => r.id} onRow={(r) => r.user.id && go(`users/${r.user.id}`)} empty="Every completed deposit was credited." columns={[
                  { head: 'User', cell: (r) => <Person name={r.user.name} email={r.user.email} />, className: 'min-w-[200px]' },
                  { head: 'Reference', cell: (r) => <span className="font-mono text-[12px]">{r.reference}</span> },
                  { head: 'USDC', cell: (r) => usdc(r.amount), align: 'right' },
                  { head: 'Since', cell: (r) => <span className="whitespace-nowrap">{ago(r.createdAt)}</span> }
                ]} />
              </div>
            </Section>

            <Section title="Negative balances" right={<Count n={d.negativeBalances.length} />}>
              <div className="mt-3">
                <Table rows={d.negativeBalances} rowKey={(r) => r.id} onRow={(r) => go(`users/${r.id}`)} empty="No negative balances." columns={[
                  { head: 'User', cell: (r) => <Person name={r.name} email={r.email} />, className: 'min-w-[200px]' },
                  { head: 'Balance', cell: (r) => usdcExact(r.balance), align: 'right' },
                  { head: 'Escrow', cell: (r) => usdcExact(r.escrow), align: 'right' },
                  { head: 'Withdrawing', cell: (r) => usdcExact(r.pendingWithdrawal), align: 'right' }
                ]} />
              </div>
            </Section>

            <Section title="Transactions flagged for review" right={<Count n={d.transactionsNeedingReview.length} />}>
              <div className="mt-3">
                <Table rows={d.transactionsNeedingReview} rowKey={(r) => r.id} onRow={(r) => r.user.id && go(`users/${r.user.id}`)} empty="Nothing flagged." columns={[
                  { head: 'User', cell: (r) => <Person name={r.user.name} email={r.user.email} />, className: 'min-w-[200px]' },
                  { head: 'Type', cell: (r) => label(r.type) },
                  { head: 'Amount', cell: (r) => usdcExact(r.amount), align: 'right' },
                  { head: 'Why', cell: (r) => <span className="text-[13px]">{r.reason || '—'}</span> },
                  { head: 'When', cell: (r) => <span className="whitespace-nowrap">{ago(r.createdAt)}</span> }
                ]} />
              </div>
            </Section>

            <Section title="Server errors" line="Grouped by route and message, kept for 30 days. Open one and mark it fixed once it's solved." right={<Count n={d.errors.length} />}>
              <div className="mt-3">
                {d.errors.length === 0 ? <Empty text="No server errors." /> : (
                  <ul className="space-y-2">
                    {d.errors.map((e) => (
                      <li key={e.id} className="rounded-[16px] border border-black/[0.09] dark:border-[#2f3336] bg-white dark:bg-black">
                        <button type="button" onClick={() => setOpenErr(openErr === e.id ? null : e.id)} aria-expanded={openErr === e.id} className="w-full text-left p-4 cursor-pointer">
                          <span className="flex items-start justify-between gap-3">
                            <span className="min-w-0">
                              <span className={cn('block text-[15px] font-medium break-words', INK)}>{e.message}</span>
                              <span className={cn('block text-[13px] font-mono mt-0.5', MUTED)}>{e.method} {e.path} · {e.statusCode || 500}</span>
                            </span>
                            <span className={cn('shrink-0 text-right text-[13px]', MUTED)}>
                              <span className={cn('block font-semibold', INK)}>{num(e.count)}×</span>
                              {ago(e.lastAt)}
                            </span>
                          </span>
                        </button>
                        {openErr === e.id && (
                          <div className="mx-4 mb-4 space-y-3">
                            {e.stack && <pre className={cn('p-3 rounded-[10px] bg-black/[0.03] dark:bg-white/[0.04] text-[12px] overflow-x-auto whitespace-pre-wrap', MUTED)}>{e.stack}</pre>}
                            <button
                              type="button"
                              disabled={resolving === e.id}
                              onClick={async () => {
                                setResolving(e.id);
                                try { await dash.post(`/errors/${e.id}/resolve`); state.reload(); } finally { setResolving(null); }
                              }}
                              className="h-9 px-4 rounded-[10px] text-[14px] font-medium bg-[#9747FF] text-white hover:bg-[#8a3df0] disabled:opacity-60 cursor-pointer"
                            >
                              {resolving === e.id ? 'Saving…' : 'Mark fixed'}
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Section>
          </>
        )}
      </Guard>
    </>
  );
}

// ---------------- Opportunities ----------------

interface ProjectRow {
  id: string; title: string; category: string; status: string; paymentStatus: string; budget: string; accepted: number; platformFee: number; applicants: number; views: number;
  client: { id: string; name: string; email: string }; creator: { id: string; name: string } | null; deadline?: string; createdAt: string;
}

export function ProjectsPage({ go, initial }: { go: Go; initial: URLSearchParams }) {
  const [q, setQ] = useState(initial.get('q') || '');
  const [status, setStatus] = useState(initial.get('status') || '');
  const dq = useDebounced(q);
  const [page, setPage] = usePageFor(JSON.stringify([dq, status]));
  const state = useDash<{ total: number; page: number; limit: number; projects: ProjectRow[] }>('/projects', { q: dq, status, page });
  return (
    <>
      <PageTitle title="Opportunities" line={state.data ? plural(state.data.total, 'opportunity', 'opportunities') : 'Projects clients post for creators to apply to.'} />
      <FilterRow>
        <SearchField value={q} onChange={setQ} placeholder="Search title" />
        <Select ariaLabel="Status" value={status} onChange={setStatus} options={[['', 'All statuses'], ['open', 'Open'], ['in_review', 'Reviewing applicants'], ['awaiting_payment', 'Waiting for payment'], ['in_progress', 'In progress'], ['delivered', 'Delivered'], ['completed', 'Completed'], ['cancelled', 'Cancelled']]} />
      </FilterRow>
      <Guard state={state}>
        {(d) => (
          <>
            <Table rows={d.projects} rowKey={(p) => p.id} onRow={(p) => p.client.id && go(`users/${p.client.id}`)} empty="No opportunities match." columns={[
              { head: 'Opportunity', cell: (p) => <Person name={p.title} email={label(p.category)} />, className: 'min-w-[220px]' },
              { head: 'Posted by', cell: (p) => <Person name={p.client.name} email={p.client.email} /> },
              { head: 'Hired', cell: (p) => p.creator?.name || '—' },
              { head: 'Status', cell: (p) => <Pill status={p.status} /> },
              { head: 'Payment', cell: (p) => <Pill status={p.paymentStatus} /> },
              { head: 'Budget', cell: (p) => p.budget, align: 'right' },
              { head: 'Agreed', cell: (p) => (p.accepted ? usdc(p.accepted) : '—'), align: 'right' },
              { head: 'Applicants', cell: (p) => num(p.applicants), align: 'right' },
              { head: 'Views', cell: (p) => num(p.views), align: 'right' },
              { head: 'Posted', cell: (p) => <span className="whitespace-nowrap">{date(p.createdAt)}</span> }
            ]} />
            <Pager page={d.page} total={d.total} limit={d.limit} onPage={setPage} />
          </>
        )}
      </Guard>
    </>
  );
}

// ---------------- Content ----------------

interface PostRow { id: string; title: string; createdAt: string; media: number; likes: number; comments: number; views: number; creator: { id: string; name: string; email: string } }
interface ReviewRow { id: string; rating: number; comment?: string; flagged: boolean; createdAt: string; by: { id: string; name: string }; about: { id: string; name: string } }

export function ContentPage({ go }: { go: Go }) {
  const [sort, setSort] = useState('newest');
  const [tab, setTab] = useState<'posts' | 'reviews'>('posts');
  const [page, setPage] = usePageFor(sort);
  const state = useDash<{ total: number; page: number; limit: number; posts: PostRow[]; reviews: ReviewRow[] }>('/content', { sort, page });
  return (
    <>
      <PageTitle title="Content" line="Posts creators share and the reviews clients leave." right={
        <Segmented ariaLabel="Content view" value={tab} onChange={setTab} options={[['posts', 'Posts'], ['reviews', 'Reviews']]} />
      } />
      {tab === 'posts' && (
        <FilterRow>
          <Select ariaLabel="Sort" value={sort} onChange={setSort} options={[['newest', 'Newest'], ['likes', 'Most liked'], ['comments', 'Most comments']]} />
        </FilterRow>
      )}
      <Guard state={state}>
        {(d) => tab === 'posts' ? (
          <>
            <Table rows={d.posts} rowKey={(p) => p.id} onRow={(p) => window.open(`/post/${p.id}`, '_blank', 'noopener')} empty="No posts yet." columns={[
              { head: 'Post', cell: (p) => p.title || 'Untitled', className: 'min-w-[220px]' },
              { head: 'Creator', cell: (p) => <button type="button" className="text-left hover:text-[#9747FF] cursor-pointer" onClick={(e) => { e.stopPropagation(); go(`users/${p.creator.id}`); }}><Person name={p.creator.name} email={p.creator.email} /></button> },
              { head: 'Photos and videos', cell: (p) => num(p.media), align: 'right' },
              { head: 'Views', cell: (p) => num(p.views), align: 'right' },
              { head: 'Likes', cell: (p) => num(p.likes), align: 'right' },
              { head: 'Comments', cell: (p) => num(p.comments), align: 'right' },
              { head: 'Posted', cell: (p) => <span className="whitespace-nowrap">{date(p.createdAt)}</span> }
            ]} />
            <Pager page={d.page} total={d.total} limit={d.limit} onPage={setPage} />
          </>
        ) : (
          <Table rows={d.reviews} rowKey={(r) => r.id} onRow={(r) => r.about.id && go(`users/${r.about.id}`)} empty="No reviews yet." columns={[
            { head: 'From', cell: (r) => r.by.name },
            { head: 'About', cell: (r) => r.about.name },
            { head: 'Rating', cell: (r) => `${r.rating} / 5`, align: 'right' },
            { head: 'Comment', cell: (r) => <span className="text-[14px]">{r.comment || '—'}{r.flagged ? ' · Flagged' : ''}</span>, className: 'min-w-[240px]' },
            { head: 'When', cell: (r) => <span className="whitespace-nowrap">{date(r.createdAt)}</span> }
          ]} />
        )}
      </Guard>
    </>
  );
}
