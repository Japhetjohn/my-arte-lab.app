import { CircleHelp, LogIn, LogOut, UserPlus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { NAV, PRIMARY_NAV, formatBadge, type NavDestination } from './navConfig';
import { useUnread } from './unread';

const ITEM =
  'w-full flex items-center gap-4 h-[52px] px-4 rounded-[12px] text-[17px] text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 cursor-pointer';

function MenuLink({ item, active, badge, onNavigate }: { item: NavDestination; active: boolean; badge?: number; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <a
      href={item.path}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        ITEM,
        active ? 'bg-[#9747FF]/[0.07] text-[#9747FF]' : 'text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04]'
      )}
    >
      <Icon className="w-[22px] h-[22px] shrink-0" strokeWidth={1.75} />
      <span className="flex-1 min-w-0 truncate">{item.label}</span>
      {badge ? (
        <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#9747FF] text-white text-[12px] font-semibold flex items-center justify-center" aria-label={`${badge} unread`}>
          {formatBadge(badge)}
        </span>
      ) : null}
    </a>
  );
}

/**
 * The whole app's navigation as one plain list (reference: Sendana side menu).
 * Signed in: pages, Messages, Notifications | Profile & Settings, Help & Support, Log out.
 * Guests: Home, Creators, Opportunities | Help & Support, Log in, Sign up.
 */
export function MenuList({ onNavigate, className }: { onNavigate?: () => void; className?: string }) {
  const { user, logout } = useAuth();
  const unread = useUnread();
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const signedIn = !!user;
  const main = signedIn ? [...PRIMARY_NAV, NAV.messages, NAV.notifications] : PRIMARY_NAV.filter((i) => !i.authOnly);
  const badgeFor = (item: NavDestination) =>
    item === NAV.messages ? unread.messages : item === NAV.notifications ? unread.notifications : 0;

  return (
    <nav aria-label="Menu" className={cn('flex flex-col gap-1', className)}>
      {main.map((item) => (
        <MenuLink key={item.path} item={item} active={item.isActive(pathname)} badge={badgeFor(item)} onNavigate={onNavigate} />
      ))}

      <div className="my-3 mx-1 border-t border-gray-100 dark:border-[#2f3032]" role="separator" />

      {signedIn && <MenuLink item={NAV.profile} active={NAV.profile.isActive(pathname)} onNavigate={onNavigate} />}
      <a href="mailto:support@myartelab.com" onClick={onNavigate} className={cn(ITEM, 'text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04]')}>
        <CircleHelp className="w-[22px] h-[22px] shrink-0" strokeWidth={1.75} />
        Help & Support
      </a>
      {signedIn ? (
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            logout();
          }}
          className={cn(ITEM, 'text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04]')}
        >
          <LogOut className="w-[22px] h-[22px] shrink-0" strokeWidth={1.75} />
          Log out
        </button>
      ) : (
        <>
          <a href="/login" onClick={onNavigate} className={cn(ITEM, 'text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04]')}>
            <LogIn className="w-[22px] h-[22px] shrink-0" strokeWidth={1.75} />
            Log in
          </a>
          <a href="/register" onClick={onNavigate} className={cn(ITEM, 'text-[#9747FF] hover:bg-[#9747FF]/[0.07]')}>
            <UserPlus className="w-[22px] h-[22px] shrink-0" strokeWidth={1.75} />
            Sign up
          </a>
        </>
      )}
    </nav>
  );
}
