import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { getAvatarUrl } from '@/lib/imageUrl';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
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
 * Left column shared by every app page: who you are (or a sign-in prompt) and the
 * primary navigation.
 */
export function AppSidebar({ showIdentity = true }: { showIdentity?: boolean } = {}) {
  const { user } = useAuth();
  const displayName =
    user?.name || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Your account';
  const username = (user as { username?: string } | null)?.username;
  const handle = username ? `@${username}` : '';
  const isVerified = !!(user?.isVerified || (user as { isFounder?: boolean } | null)?.isFounder);

  return (
    <>
      {user && !showIdentity ? null : user ? (
        <a
          href="/profile"
          className="flex items-center gap-3 px-3 py-2 -mx-0 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.05] transition-colors"
        >
          <RailAvatar src={user.avatar} name={displayName} size={40} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="text-[15px] font-semibold text-gray-900 dark:text-gray-100 truncate">{displayName}</span>
              {isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
            </span>
            <span className="block text-[13px] text-gray-500 dark:text-gray-400 truncate">
              {user.role === 'creator' ? 'Creator' : 'Client'}
              {handle && ` · ${handle}`}
            </span>
          </span>
        </a>
      ) : (
        <div className="px-3">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Join MyArteLab</p>
          <RailText className="mt-1 mb-3">Book African creatives, or showcase your work and get booked.</RailText>
          <a
            href="/login"
            className="inline-flex items-center justify-center w-full h-[56px] rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[16px] font-semibold transition-colors"
          >
            Sign in
          </a>
        </div>
      )}
      <div className={user && !showIdentity ? '' : 'border-t border-gray-200 dark:border-[#2f3032] pt-4'}>
        <SidebarNav />
      </div>
    </>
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
