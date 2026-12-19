import { Login, Logout, MessageQuestion, type Icon } from 'iconsax-reactjs';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { NAV, PRIMARY_NAV, formatBadge, type NavDestination } from './navConfig';
import { useUnread } from './unread';

/*
 * The app's menu, styled after Sendana's side menu: Inter 16px, 48px rows, 20px icons,
 * nothing around the rows (no boxes, no dividers). The current page is shown by colour
 * and a filled icon. Log out sits at the bottom, on its own.
 */
const ROW =
  'w-full flex items-center gap-4 h-12 px-3 text-[16px] leading-none text-left transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded-[10px] cursor-pointer';
const IDLE = 'text-[#414651] dark:text-gray-300 hover:text-[#9747FF]';
const ACTIVE = 'text-[#9747FF] font-semibold';

function Row({
  href,
  icon: I,
  label,
  active = false,
  badge = 0,
  onClick,
}: {
  href?: string;
  icon: Icon;
  label: string;
  active?: boolean;
  badge?: number;
  onClick?: () => void;
}) {
  const content = (
    <>
      <I size={20} color="currentColor" variant={active ? 'Bold' : 'Linear'} className="shrink-0" />
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {badge > 0 && (
        <span
          className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#9747FF] text-white text-[11px] font-semibold flex items-center justify-center"
          aria-label={`${badge} unread`}
        >
          {formatBadge(badge)}
        </span>
      )}
    </>
  );
  const className = cn(ROW, active ? ACTIVE : IDLE);
  return href ? (
    <a href={href} onClick={onClick} aria-current={active ? 'page' : undefined} className={className}>
      {content}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {content}
    </button>
  );
}

/**
 * Signed in: Home, Creators, Opportunities, Bookings, Wallet, Messages, Notifications,
 * Help & Support, and Log out at the bottom. Profile & Settings is the header avatar.
 * Guests: Home, Creators, Opportunities, and Log in (the sign-in page links to sign-up).
 *
 * `fill` stretches the menu to its container's height so Log out / Log in sits at the bottom.
 */
export function MenuList({ onNavigate, className, fill = false }: { onNavigate?: () => void; className?: string; fill?: boolean }) {
  const { user, logout } = useAuth();
  const unread = useUnread();
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const signedIn = !!user;
  const main = signedIn ? [...PRIMARY_NAV, NAV.messages, NAV.notifications] : PRIMARY_NAV.filter((i) => !i.authOnly);
  const badgeFor = (item: NavDestination) =>
    item === NAV.messages ? unread.messages : item === NAV.notifications ? unread.notifications : 0;

  return (
    <nav aria-label="Menu" className={cn('flex flex-col', fill && 'h-full', className)}>
      <ul className="grid gap-y-2">
        {main.map((item) => (
          <li key={item.path}>
            <Row href={item.path} icon={item.icon} label={item.label} active={item.isActive(pathname)} badge={badgeFor(item)} onClick={onNavigate} />
          </li>
        ))}
        {signedIn && (
          <li>
            <Row href="mailto:support@myartelab.com" icon={MessageQuestion} label="Help & Support" onClick={onNavigate} />
          </li>
        )}
      </ul>

      <div className={fill ? 'mt-auto pt-6' : 'mt-8'}>
        {signedIn ? (
          <Row
            icon={Logout}
            label="Log out"
            onClick={() => {
              onNavigate?.();
              logout();
            }}
          />
        ) : (
          <Row href="/login" icon={Login} label="Log in" onClick={onNavigate} />
        )}
      </div>
    </nav>
  );
}
