import { useMemo, useState, type ReactNode } from 'react';
import { SearchNormal1 } from 'iconsax-reactjs';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/spinner';
import { StatusPill } from '@/components/booking/BookingScreen';
import { LINE_INPUT, LINE_SELECT } from '@/components/ui/fieldStyles';
import { CARD_OUTLINE } from '@/components/booking/bookingStyles';
import { compact, label, toneOf } from './format';

export const INK = 'text-[#111827] dark:text-[#e7e9ea]';
export const MUTED = 'text-gray-500 dark:text-[#71767b]';

export function PageTitle({ title, line, right }: { title: string; line?: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
      <div className="min-w-0">
        <h1 className={cn('text-[26px] leading-[1.2] font-semibold tracking-[-0.01em]', INK)}>{title}</h1>
        {line && <p className={cn('mt-1 text-[15px]', MUTED)}>{line}</p>}
      </div>
      {right}
    </div>
  );
}

export function Section({ title, line, right, children, className }: { title: string; line?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('mt-10 first:mt-0', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <div>
          <h2 className={cn('text-[18px] font-semibold', INK)}>{title}</h2>
          {line && <p className={cn('text-[14px]', MUTED)}>{line}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

/** A headline number with its label, and an optional comparison line. */
export function Tile({ label: l, value, sub, trend, onClick }: { label: string; value: ReactNode; sub?: ReactNode; trend?: { text: string; up: boolean | null }; onClick?: () => void }) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(CARD_OUTLINE, 'text-left min-w-0 bg-white dark:bg-black', onClick && 'cursor-pointer hover:border-[#9747FF]/50 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40')}
    >
      <p className={cn('text-[14px]', MUTED)}>{l}</p>
      <p className={cn('mt-2 text-[19px] sm:text-[24px] leading-tight font-semibold tabular-nums break-words', INK)}>{value}</p>
      {(trend || sub) && (
        <p className={cn('mt-2 text-[13px] leading-snug', MUTED)}>
          {trend && (
            <span className={cn('font-medium mr-1', trend.up === true ? 'text-emerald-700 dark:text-emerald-400' : trend.up === false ? 'text-red-600 dark:text-red-400' : '')}>
              {trend.text}
            </span>
          )}
          {sub}
        </p>
      )}
    </Comp>
  );
}

export const TileGrid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{children}</div>
);

/** Rows of label → value (the app's "Fact" list style). */
export function KeyList({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <div className={cn(CARD_OUTLINE, 'py-1 bg-white dark:bg-black')}>
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between gap-3 min-h-[44px] py-2">
          <span className={cn('text-[15px]', MUTED)}>{k}</span>
          <span className={cn('text-[15px] font-medium tabular-nums text-right min-w-0', INK)}>{v}</span>
        </div>
      ))}
    </div>
  );
}

/** Counts per status, as a list with pills (status colours carry a label, never colour alone). */
export function StatusCounts({ counts, empty = 'Nothing yet.' }: { counts: Record<string, number>; empty?: string }) {
  const rows = Object.entries(counts || {}).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return <p className={cn('text-[15px] py-3', MUTED)}>{empty}</p>;
  return (
    <div className={cn(CARD_OUTLINE, 'py-1 bg-white dark:bg-black')}>
      {rows.map(([k, n]) => (
        <div key={k} className="flex items-center justify-between gap-3 min-h-[44px] py-1.5">
          <StatusPill tone={toneOf(k)} label={label(k)} />
          <span className={cn('text-[15px] font-semibold tabular-nums', INK)}>{n.toLocaleString('en-US')}</span>
        </div>
      ))}
    </div>
  );
}

export const Pill = ({ status }: { status?: string | null }) => <StatusPill tone={toneOf(status)} label={label(status)} />;

/** Segmented control (range picker, tabs). */
export function Segmented<T extends string>({ value, options, onChange, ariaLabel }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="inline-flex flex-wrap gap-1 p-1 rounded-[12px] bg-black/[0.04] dark:bg-[#16181c]">
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={v === value}
          onClick={() => onChange(v)}
          className={cn(
            'h-9 px-3.5 rounded-[9px] text-[14px] font-medium cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 transition-colors whitespace-nowrap',
            v === value ? 'bg-white dark:bg-black text-[#111827] dark:text-[#e7e9ea] shadow-sm' : 'text-gray-500 dark:text-[#71767b] hover:text-[#111827] dark:hover:text-[#e7e9ea]'
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative flex-1 min-w-[200px] max-w-[420px]">
      <span className="sr-only">{placeholder}</span>
      <SearchNormal1 size={18} color="currentColor" className={cn('absolute left-0 top-1/2 -translate-y-1/2', MUTED)} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cn(LINE_INPUT, 'pl-7')} />
    </label>
  );
}

export function Select({ value, onChange, options, ariaLabel }: { value: string; onChange: (v: string) => void; options: Array<[string, string]>; ariaLabel: string }) {
  return (
    <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} className={cn(LINE_SELECT, 'w-auto min-w-[140px] bg-transparent')}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

export const FilterRow = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-end gap-x-6 gap-y-3 mb-5">{children}</div>;

export function Loading({ line = 'Loading…' }: { line?: string }) {
  return (
    <div className={cn('flex items-center gap-3 py-16 justify-center text-[15px]', MUTED)} role="status">
      <Spinner size="sm" /> {line}
    </div>
  );
}

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="py-12 text-center">
      <p className="text-[15px] text-red-600 dark:text-red-400">{text}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-3 text-[15px] font-medium text-[#9747FF] hover:underline cursor-pointer">Try again</button>
      )}
    </div>
  );
}

export const Empty = ({ text }: { text: string }) => <p className={cn('text-[15px] py-6', MUTED)}>{text}</p>;

/** Plain table: horizontal scroll on small screens, rows clickable when `onRow` is set. */
export function Table<R>({ columns, rows, onRow, empty = 'Nothing here yet.', rowKey }: {
  columns: Array<{ head: string; cell: (r: R) => ReactNode; align?: 'right'; className?: string }>;
  rows: R[];
  onRow?: (r: R) => void;
  empty?: string;
  rowKey: (r: R, i: number) => string;
}) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <div className={cn(CARD_OUTLINE, 'p-0 overflow-x-auto bg-white dark:bg-black')}>
      <table className="w-full text-[14px] border-collapse">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.head} scope="col" className={cn('px-4 h-11 font-medium whitespace-nowrap border-b border-black/[0.06] dark:border-[#2f3336]', MUTED, c.align === 'right' ? 'text-right' : 'text-left')}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={rowKey(r, i)}
              onClick={onRow ? () => onRow(r) : undefined}
              onKeyDown={onRow ? (e) => { if (e.key === 'Enter') onRow(r); } : undefined}
              tabIndex={onRow ? 0 : undefined}
              className={cn('border-b last:border-b-0 border-black/[0.05] dark:border-[#2f3336]/60', onRow && 'cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.03] outline-none focus-visible:bg-[#9747FF]/[0.06]')}
            >
              {columns.map((c) => (
                <td key={c.head} className={cn('px-4 py-3 align-middle', INK, c.align === 'right' && 'text-right tabular-nums whitespace-nowrap', c.className)}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  const btn = 'h-10 px-4 rounded-[10px] text-[14px] font-medium cursor-pointer border border-[#d5d8dd] dark:border-[#2f3336] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-white/[0.04]';
  return (
    <div className={cn('flex items-center justify-between gap-3 mt-4 text-[14px]', MUTED)}>
      <span>Page {page} of {pages} · {total.toLocaleString('en-US')} total</span>
      <div className="flex gap-2">
        <button type="button" className={cn(btn, INK)} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button type="button" className={cn(btn, INK)} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

// ---------- Bar chart (one series, brand purple, hover tooltip, table for screen readers) ----------

import type { Point } from './format';
export type { Point };

const pointLabel = (t: string) => {
  const d = new Date(t.length === 7 ? `${t}-01T00:00:00Z` : `${t}T00:00:00Z`);
  return t.length === 7
    ? d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
};

export function BarChart({ title, points, format, total }: { title: string; points: Point[]; format: (v: number) => string; total: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = useMemo(() => Math.max(0, ...points.map((p) => p.v)), [points]);
  const shown = hover !== null ? points[hover] : null;
  return (
    <figure className={cn(CARD_OUTLINE, 'bg-white dark:bg-black min-w-0')}>
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className={cn('text-[14px]', MUTED)}>{title}</span>
        <span className={cn('text-[13px] tabular-nums', MUTED)} aria-live="polite">
          {shown ? `${pointLabel(shown.t)} · ${format(shown.v)}` : ''}
        </span>
      </figcaption>
      <p className={cn('mt-1 text-[22px] font-semibold tabular-nums', INK)}>{total}</p>
      <div className="relative mt-4 h-[140px]" onMouseLeave={() => setHover(null)}>
        {/* Recessive grid: top and middle lines, labelled once. */}
        <div className="absolute inset-x-0 top-0 border-t border-dashed border-black/[0.07] dark:border-white/[0.08]" />
        <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-black/[0.07] dark:border-white/[0.08]" />
        <span className={cn('absolute right-0 -top-[18px] text-[11px] tabular-nums', MUTED)}>{max ? compact(max) : ''}</span>
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-black/[0.12] dark:border-white/[0.15]" aria-hidden="true">
          {points.map((p, i) => (
            <div
              key={p.t}
              className="relative flex-1 h-full flex items-end cursor-crosshair"
              onMouseEnter={() => setHover(i)}
              onTouchStart={() => setHover(i)}
            >
              <div
                className={cn('w-full rounded-t-[4px] transition-colors', hover === i ? 'bg-[#7427dc]' : 'bg-[#9747FF]', p.v > 0 && 'min-h-[3px]')}
                style={{ height: max ? `${(p.v / max) * 100}%` : 0 }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className={cn('mt-2 flex justify-between text-[12px]', MUTED)} aria-hidden="true">
        <span>{points[0] ? pointLabel(points[0].t) : ''}</span>
        <span>{points.length ? pointLabel(points[points.length - 1].t) : ''}</span>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>{points.filter((p) => p.v).map((p) => <tr key={p.t}><th scope="row">{pointLabel(p.t)}</th><td>{format(p.v)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

/** Counts per label with a thin bar for share (one hue; the number is always written). */
export function Breakdown({ counts, empty = 'Nothing yet.' }: { counts: Record<string, number>; empty?: string }) {
  const rows = Object.entries(counts || {}).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return <Empty text={empty} />;
  const total = rows.reduce((s, [, n]) => s + n, 0) || 1;
  return (
    <div className={cn(CARD_OUTLINE, 'py-2 bg-white dark:bg-black')}>
      {rows.map(([k, n]) => (
        <div key={k} className="py-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className={cn('text-[15px] truncate', INK)}>{k}</span>
            <span className={cn('text-[14px] tabular-nums whitespace-nowrap', MUTED)}>
              <span className={cn('font-semibold', INK)}>{n.toLocaleString('en-US')}</span> · {Math.round((n / total) * 100)}%
            </span>
          </div>
          <div className="mt-1.5 h-[6px] rounded-full bg-black/[0.05] dark:bg-white/[0.08] overflow-hidden" aria-hidden="true">
            <div className="h-full rounded-full bg-[#9747FF]" style={{ width: `${Math.max(2, (n / total) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
