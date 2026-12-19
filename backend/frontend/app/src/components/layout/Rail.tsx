import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { getAvatarUrl } from '@/lib/imageUrl';
import { SidebarNav } from './Sidebar';

/*
 * Side-column ("rail") building blocks shared by every desktop page.
 *
 * Design rules (NN/g right-rail guidance + Refactoring UI):
 * - Content sits directly on the page background: no cards, shadows or nested boxes.
 * - Hierarchy comes from type and grey tones, not colour or decorative icons.
 * - Purple is reserved for links/actions and the active state; no other accent colours.
 * - Sections are separated by spacing and a single hairline, with a small uppercase heading.
 */

export const RAIL_HEADING_CLASS =
  'text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500 dark:text-gray-400';

interface RailSectionProps {
  title?: string;
  action?: { label: string; href?: string; onClick?: () => void };
  children: ReactNode;
  className?: string;
}

/** A titled group in a side column. Consecutive sections are divided by a hairline. */
export function RailSection({ title, action, children, className }: RailSectionProps) {
  return (
    <section className={cn('pt-5 first:pt-0 border-t first:border-t-0 border-gray-200 dark:border-[#2f3032]', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between mb-3">
          {title && <h3 className={RAIL_HEADING_CLASS}>{title}</h3>}
          {action &&
            (action.href ? (
              <a href={action.href} className="text-xs font-medium text-[#9747FF] hover:underline">
                {action.label}
              </a>
            ) : (
              <button type="button" onClick={action.onClick} className="text-xs font-medium text-[#9747FF] hover:underline cursor-pointer">
                {action.label}
              </button>
            ))}
        </div>
      )}
      {children}
    </section>
  );
}

/** Label / value row for small summaries (counts, amounts, dates). */
export function RailStat({ label, value, emphasis = false }: { label: string; value: ReactNode; emphasis?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-sm text-gray-500 dark:text-gray-400">{label}</span>
      <span
        className={cn(
          'text-sm tabular-nums text-right',
          emphasis ? 'font-semibold text-gray-900 dark:text-gray-100' : 'font-medium text-gray-800 dark:text-gray-200'
        )}
      >
        {value}
      </span>
    </div>
  );
}

/** Short explanatory copy. */
export function RailText({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-sm leading-relaxed text-gray-600 dark:text-gray-400', className)}>{children}</p>;
}

/** Plain list of short points (no icons). */
export function RailList({ items }: { items: string[] }) {
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item} className="text-sm leading-snug text-gray-600 dark:text-gray-400">
          {item}
        </li>
      ))}
    </ul>
  );
}

/** Text link row, e.g. "Explore creators". */
export function RailLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="block py-1.5 text-sm font-medium text-[#9747FF] hover:underline">
      {children}
    </a>
  );
}

/** Small avatar with an initial fallback, in neutral tones. */
export function RailAvatar({ src, name, size = 36 }: { src?: string; name?: string; size?: number }) {
  return (
    <span
      className="rounded-full overflow-hidden bg-gray-100 dark:bg-white/10 flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      {src ? (
        <img src={getAvatarUrl(src)} alt="" className="w-full h-full object-cover" />
      ) : (
        <span className="text-gray-600 dark:text-gray-300 font-semibold" style={{ fontSize: Math.round(size * 0.4) }}>
          {(name || '?').trim().charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}

/**
 * Left column shared by every desktop page: just the menu, as tall as the window,
 * with Log out at the bottom. Who you are is the avatar in the header.
 */
export function AppSidebar() {
  return (
    <div className="h-[calc(100vh-112px)] min-h-[440px]">
      <SidebarNav fill />
    </div>
  );
}

/** Shared escrow explainer, so every page tells the same story in the same words. */
export function EscrowNote({ title = 'Escrow protection' }: { title?: string }) {
  return (
    <RailSection title={title}>
      <RailText className="mb-3">
        Payments are held in escrow and only released when the client approves the delivered work.
      </RailText>
      <RailList
        items={[
          'Funds released only after approval',
          'Clear milestones and revision rounds',
          'Refunds if a project is not delivered',
        ]}
      />
    </RailSection>
  );
}
