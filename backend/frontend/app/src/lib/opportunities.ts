/**
 * Opportunities (client projects) — display helpers, search/filter/sort and application states.
 * Everything here maps to fields and statuses that exist in the Project / Application models;
 * nothing is invented (no "saved", no "under review": the API never sets those).
 */
import { formatCategory } from '@/lib/formatCategory';

export interface OpportunityLike {
  _id: string;
  title?: string;
  description?: string;
  category?: string;
  budget?: { min?: number; max?: number; currency?: string; negotiable?: boolean };
  timeline?: string;
  deadline?: string;
  skillsRequired?: string[];
  deliverables?: string[];
  status?: string;
  createdAt?: string;
  applicationsCount?: number;
  applicantCount?: number;
  clientId?: {
    _id?: string; id?: string; name?: string; firstName?: string; lastName?: string; avatar?: string;
    isVerified?: boolean;
    /** Opportunities this client has posted, and how many they hired someone for. */
    stats?: { posted: number; hired: number };
  } | string | null;
}

/** "12 opportunities posted · 5 hired" (empty when unknown). */
export function clientTrackRecord(p: OpportunityLike): string {
  const c = p.clientId;
  if (!c || typeof c !== 'object' || !c.stats) return '';
  const { posted, hired } = c.stats;
  return `${posted} ${posted === 1 ? 'opportunity' : 'opportunities'} posted · ${hired} hired`;
}

export const clientVerified = (p: OpportunityLike) => !!(p.clientId && typeof p.clientId === 'object' && p.clientId.isVerified);

/** Timeline values allowed by the Project model, in words. Unknown values are shown as entered. */
const TIMELINE_LABEL: Record<string, string> = {
  urgent: 'Urgent',
  '1-week': 'Within 1 week',
  '2-weeks': 'Within 2 weeks',
  '1-month': 'Within 1 month',
  '2-months': 'Within 2 months',
  '3-months': 'Within 3 months',
  flexible: 'Flexible timing',
};
export const timelineLabel = (t?: string) => (t ? TIMELINE_LABEL[t] || t : '');

/** A sensible prefill for the proposal's own timeline field ("urgent" is not a turnaround). */
export function suggestedTurnaround(t?: string): string {
  if (!t || t === 'urgent' || t === 'flexible') return '';
  return TIMELINE_LABEL[t] ? TIMELINE_LABEL[t].replace('Within ', '') : t;
}

export function budgetLabel(b?: OpportunityLike['budget']): string {
  if (!b || (b.min == null && b.max == null)) return '';
  const cur = b.currency || 'USDC';
  const fmt = (n: number) => n.toLocaleString('en-US');
  const min = b.min ?? b.max!;
  const max = b.max ?? b.min!;
  return min === max ? `${fmt(min)} ${cur}` : `${fmt(min)}–${fmt(max)} ${cur}`;
}

export function clientName(p: OpportunityLike): string {
  const c = p.clientId;
  if (!c || typeof c === 'string') return 'Client';
  return c.name || `${c.firstName || ''} ${c.lastName || ''}`.trim() || 'Client';
}

export function clientIdOf(p: OpportunityLike): string {
  const c = p.clientId;
  if (!c) return '';
  return typeof c === 'string' ? c : String(c._id || c.id || '');
}

export const proposalCount = (p: OpportunityLike) => p.applicationsCount ?? p.applicantCount ?? 0;

const DAY = 86_400_000;

/**
 * Deadline as words. Deadlines are date-only values (stored as midnight UTC), so compare calendar
 * days: the deadline day itself still counts, and `passed` is true from the next day on.
 */
export function deadlineInfo(deadline?: string, now = Date.now()): { text: string; passed: boolean; daysLeft: number } | null {
  if (!deadline) return null;
  const d = new Date(deadline);
  if (Number.isNaN(d.getTime())) return null;
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const today = new Date(now);
  const daysLeft = Math.round(
    (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / DAY
  );
  if (daysLeft < 0) return { text: `Deadline passed (${date})`, passed: true, daysLeft };
  const when = daysLeft === 0 ? 'today' : daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`;
  return { text: `Due ${date} (${when})`, passed: false, daysLeft };
}

// ---------------------------------------------------------------------------------------------
// Application states — derived from Application.status (pending/accepted/rejected/withdrawn)
// and the project's own status. "Closed" = still pending but the project stopped taking proposals.
// ---------------------------------------------------------------------------------------------
export type ApplicationState = 'submitted' | 'accepted' | 'declined' | 'withdrawn' | 'closed';

export function applicationState(appStatus?: string, projectStatus?: string): ApplicationState {
  if (appStatus === 'accepted') return 'accepted';
  if (appStatus === 'rejected') return 'declined';
  if (appStatus === 'withdrawn') return 'withdrawn';
  if (projectStatus && projectStatus !== 'open') return 'closed';
  return 'submitted';
}

// ---------------------------------------------------------------------------------------------
// Search, category filter and sort (client-side over the open opportunities the page loads)
// ---------------------------------------------------------------------------------------------
export type OpportunitySort = 'newest' | 'deadline' | 'budget';

export interface OpportunityFilters {
  query: string;
  category: string; // '' = all
  sort: OpportunitySort;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const time = (s?: string) => (s ? new Date(s).getTime() || 0 : 0);

/** Sorts worth offering for this list: deadline only when 2+ opportunities have an upcoming one. */
export function availableSorts(list: OpportunityLike[], now = Date.now()): { key: OpportunitySort; label: string }[] {
  const opts: { key: OpportunitySort; label: string }[] = [{ key: 'newest', label: 'Newest' }];
  const upcoming = list.filter((p) => {
    const d = deadlineInfo(p.deadline, now);
    return d && !d.passed;
  }).length;
  if (upcoming >= 2) opts.push({ key: 'deadline', label: 'Deadline soonest' });
  if (list.filter((p) => p.budget?.max != null || p.budget?.min != null).length >= 2) {
    opts.push({ key: 'budget', label: 'Highest budget' });
  }
  return opts;
}

export function filterOpportunities<T extends OpportunityLike>(list: T[], f: OpportunityFilters, now = Date.now()): T[] {
  const terms = norm(f.query).split(/\s+/).filter(Boolean);
  const result = list.filter((p) => {
    if (f.category && p.category !== f.category) return false;
    if (!terms.length) return true;
    const haystack = norm(
      [p.title, p.description, formatCategory(p.category), clientName(p), ...(p.skillsRequired || []), ...(p.deliverables || [])]
        .filter(Boolean)
        .join(' ')
    );
    return terms.every((t) => haystack.includes(t));
  });

  if (f.sort === 'deadline') {
    // Upcoming deadlines first (soonest first), then no deadline, then passed deadlines.
    const rank = (p: OpportunityLike) => {
      const d = deadlineInfo(p.deadline, now);
      if (!d) return [1, 0];
      return d.passed ? [2, -time(p.deadline)] : [0, time(p.deadline)];
    };
    return [...result].sort((a, b) => {
      const [ra, ta] = rank(a);
      const [rb, tb] = rank(b);
      return ra - rb || ta - tb;
    });
  }
  if (f.sort === 'budget') {
    const top = (p: OpportunityLike) => p.budget?.max ?? p.budget?.min ?? 0;
    return [...result].sort((a, b) => top(b) - top(a));
  }
  return [...result].sort((a, b) => time(b.createdAt) - time(a.createdAt));
}

/** Category chips: only categories that at least one open opportunity has, most common first. */
export function categoryCounts(list: OpportunityLike[]): { slug: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  list.forEach((p) => p.category && counts.set(p.category, (counts.get(p.category) || 0) + 1));
  return [...counts.entries()]
    .map(([slug, count]) => ({ slug, label: formatCategory(slug), count }))
    .sort((a, b) => (a.slug === 'other' ? 1 : b.slug === 'other' ? -1 : b.count - a.count || a.label.localeCompare(b.label)));
}

/** The API's error message, if the request reached the server. */
export function apiErrorMessage(error: unknown): { message: string; reachedServer: boolean } {
  const res = (error as { response?: { data?: { message?: string } } } | null)?.response;
  return { message: res?.data?.message || '', reachedServer: !!res };
}
