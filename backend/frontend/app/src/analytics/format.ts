import type { StatusTone } from '@/lib/bookingStatus';

/** "1,234.50 USDC" (two decimals). */
export const usdc = (n: number | null | undefined) =>
  `${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`;

/** Exact small amounts such as network fees: "0.1462 USDC". */
export const usdcExact = (n: number | null | undefined) =>
  `${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })} USDC`;

export const num = (n: number | null | undefined) => (Number(n) || 0).toLocaleString('en-US');

/** Compact number for tiles: 1.2k, 3.4M. */
export const compact = (n: number | null | undefined) =>
  (Number(n) || 0).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function date(d?: string | Date | null) {
  if (!d) return '—';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function dateTime(d?: string | Date | null) {
  if (!d) return '—';
  const x = new Date(d);
  return Number.isNaN(x.getTime())
    ? '—'
    : x.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** "3m ago", "5h ago", "2d ago", then a date. */
export function ago(d?: string | Date | null) {
  if (!d) return 'Never';
  const ms = Date.now() - new Date(d).getTime();
  if (Number.isNaN(ms)) return '—';
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days}d ago`;
  return date(d);
}

/** Change vs the previous period: "+12%" / "−5%" / "New". */
export function change(now: number, prev: number): { text: string; up: boolean | null } {
  if (!prev && !now) return { text: 'No change', up: null };
  if (!prev) return { text: 'New', up: true };
  const pct = Math.round(((now - prev) / prev) * 100);
  if (pct === 0) return { text: 'No change', up: null };
  return { text: `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`, up: pct > 0 };
}

export const label = (s?: string | null) =>
  !s ? '—' : s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Status colour from the app's status family. */
export function toneOf(status?: string | null): StatusTone {
  const s = String(status || '').toLowerCase();
  if (['completed', 'released', 'credited', 'confirmed', 'finalized', 'success', 'paid', 'delivered', 'approved'].includes(s)) return 'done';
  if (['failed', 'disputed', 'reversed', 'needs_review', 'refunded', 'expired', 'rejected'].includes(s)) return 'alert';
  if (['cancelled', 'declined', 'draft', 'stopped'].includes(s)) return 'stopped';
  if (['in_progress', 'awaiting_payment', 'creator_sent', 'open'].includes(s)) return 'action';
  return 'waiting';
}

export interface Point { t: string; v: number }

/** Fill missing days/months with zero so the time axis is continuous. */
export function fillSeries(points: Point[], unit: 'day' | 'month', range: string): Point[] {
  const byKey = new Map(points.map((p) => [p.t, p.v]));
  const out: Point[] = [];
  const now = new Date();
  if (unit === 'day') {
    const days = range === '7d' ? 7 : range === '90d' ? 90 : 30;
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const k = d.toISOString().slice(0, 10);
      out.push({ t: k, v: byKey.get(k) || 0 });
    }
    return out;
  }
  const first = range === 'all' && points.length ? points[0].t : null;
  const months = first
    ? Math.max(1, (now.getUTCFullYear() - Number(first.slice(0, 4))) * 12 + now.getUTCMonth() - (Number(first.slice(5, 7)) - 1) + 1)
    : 12;
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const k = d.toISOString().slice(0, 7);
    out.push({ t: k, v: byKey.get(k) || 0 });
  }
  return out;
}

