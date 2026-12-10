import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Search, X, Clock, LogOut, ChevronDown, UserPen, Bell, Lock } from 'lucide-react';
import type { User as UserType } from '@/types';
import { getAvatarUrl } from '@/lib/imageUrl';
import { cn } from '@/lib/utils';
import { NAV, formatBadge, type NavDestination } from './navConfig';
import { Wordmark } from './Wordmark';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';

/** Direct entries into the Profile & Settings page, so account controls are named, not hidden behind the avatar. */
const ACCOUNT_SHORTCUTS = [
  { tab: 'profile', label: 'Edit profile', icon: UserPen },
  { tab: 'notifications', label: 'Notifications', icon: Bell },
  { tab: 'security', label: 'Security & password', icon: Lock },
] as const;

interface TopNavigationProps {
  user: UserType | null;
  unreadNotifications: number;
  unreadMessages: number;
  onLogout?: () => void;
  onNavigate?: (path: string) => void;
}

/**
 * Global top bar (all screen sizes): logo + utilities only.
 * Primary destinations live in the sidebar (desktop) and bottom bar (mobile);
 * Messages, Notifications and the account menu (Profile & Settings, Sign out) live here.
 */
export function TopNavigation({
  user,
  unreadNotifications,
  unreadMessages,
  onLogout,
  onNavigate,
}: TopNavigationProps) {
  const isVerifiedUser = !!(user?.isVerified || (user as { isFounder?: boolean } | null)?.isFounder);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileSearchQuery, setMobileSearchQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Load recent searches from localStorage on mount or search toggle
  useEffect(() => {
    try {
      const stored = localStorage.getItem('myartelab_search_history');
      if (stored) {
        setRecentSearches(JSON.parse(stored));
      }
    } catch {
      setRecentSearches([]);
    }
  }, [mobileSearchOpen]);

  // Focus input when search bar opens
  useEffect(() => {
    if (mobileSearchOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
  }, [mobileSearchOpen]);

  const executeSearch = (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;

    // Save to history using same key as Explore.tsx
    try {
      const stored = localStorage.getItem('myartelab_search_history');
      const history = stored ? JSON.parse(stored) : [];
      const filtered = history.filter((h: string) => h.toLowerCase() !== trimmed.toLowerCase());
      localStorage.setItem('myartelab_search_history', JSON.stringify([trimmed, ...filtered].slice(0, 8)));
    } catch {}

    setMobileSearchOpen(false);

    const targetUrl = `/creators?q=${encodeURIComponent(trimmed)}`;
    if (window.location.pathname === '/creators') {
      window.location.search = `?q=${encodeURIComponent(trimmed)}`;
    } else {
      if (onNavigate) {
        onNavigate(targetUrl);
      } else {
        window.location.href = targetUrl;
      }
    }
  };

  const handleMobileSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch(mobileSearchQuery);
  };

  const handleNavClick = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.location.assign(path);
    }
  };

  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  const renderUtilityIcon = (item: NavDestination, count: number) => {
    const Icon = item.icon;
    const active = item.isActive(pathname);
    return (
      <button
        type="button"
        onClick={() => handleNavClick(item.path)}
        aria-label={`${item.label}${count > 0 ? ` (${count} unread)` : ''}`}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'relative flex items-center justify-center w-[44px] h-[44px] rounded-full transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
          active
            ? 'text-[#9747FF] bg-[#9747FF]/10'
            : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06]'
        )}
      >
        <Icon className="w-[20px] h-[20px]" strokeWidth={active ? 2.25 : 1.9} />
        {count > 0 && (
          <span className="absolute top-[3px] right-[2px] min-w-[16px] h-[16px] px-[4px] rounded-full bg-[#9747FF] text-white text-[10px] font-bold leading-none flex items-center justify-center ring-2 ring-white dark:ring-[#18191a] pointer-events-none">
            {formatBadge(count)}
          </span>
        )}
      </button>
    );
  };

  const profileActive = NAV.profile.isActive(pathname);

  const renderAccountMenu = () => (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account: profile, settings and sign out"
          data-testid="account-menu-trigger"
          className={cn(
            'flex items-center gap-1 lg:gap-2 h-[44px] lg:h-[40px] pl-[4px] pr-[4px] lg:pr-[10px] rounded-full transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
            profileActive ? 'bg-[#9747FF]/10' : 'hover:bg-gray-100 dark:hover:bg-white/[0.06]'
          )}
        >
          <img
            src={getAvatarUrl(user?.avatar)}
            alt=""
            className={cn(
              'w-[32px] h-[32px] rounded-full object-cover border',
              profileActive ? 'border-[#9747FF]' : 'border-gray-200 dark:border-gray-700'
            )}
          />
          <span className="hidden lg:flex items-center gap-1 max-w-[160px] text-sm font-medium text-gray-800 dark:text-gray-200">
            <span className="truncate">{user?.name || 'Account'}</span>
            {isVerifiedUser && <VerifiedBadge size="sm" showTooltip={false} />}
          </span>
          <ChevronDown aria-hidden="true" className="w-4 h-4 text-gray-400" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60 p-1.5 rounded-xl">
        <DropdownMenuLabel className="px-2.5 py-2 font-normal">
          <p className="flex items-center gap-1.5 text-[15px] font-semibold text-gray-900 dark:text-gray-100 min-w-0">
            <span className="truncate">{user?.name || 'Account'}</span>
            {isVerifiedUser && <VerifiedBadge size="sm" showTooltip={false} />}
          </p>
          {user?.email && <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">{user.email}</p>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => handleNavClick(NAV.profile.path)}
          className={cn('cursor-pointer gap-3 px-3 py-3 rounded-[10px] text-[15px]', profileActive && 'text-[#9747FF] font-semibold')}
        >
          <NAV.profile.icon className="w-[18px] h-[18px]" />
          {NAV.profile.label}
        </DropdownMenuItem>
        {ACCOUNT_SHORTCUTS.map(({ tab, label, icon: Icon }) => (
          <DropdownMenuItem
            key={tab}
            onSelect={() => handleNavClick(`${NAV.profile.path}?tab=${tab}`)}
            className="cursor-pointer gap-3 px-3 py-3 rounded-[10px] text-[15px]"
          >
            <Icon className="w-[18px] h-[18px]" />
            {label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => onLogout?.()}
          className="cursor-pointer gap-3 px-3 py-3 rounded-[10px] text-[15px]"
        >
          <LogOut className="w-[18px] h-[18px]" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <header className="sticky top-0 z-50 w-full bg-white dark:bg-[#18191a] border-b border-gray-200/80 dark:border-[#2f3032] transition-colors">
      <div className="max-w-7xl mx-auto h-[56px] lg:h-16 px-[16px] sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        {/* Logo */}
        <a
          href="/home"
          onClick={(e) => {
            e.preventDefault();
            handleNavClick('/home');
          }}
          className="flex items-center shrink-0 py-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded-md"
          aria-label="MyArteLab Home"
        >
          <Wordmark className="text-[24px] lg:text-[28px]" />
        </a>

        {/* Utilities */}
        <div className="flex items-center gap-[2px] lg:gap-1.5">
          <button
            type="button"
            onClick={() => setMobileSearchOpen(!mobileSearchOpen)}
            className={cn(
              'lg:hidden flex items-center justify-center w-[44px] h-[44px] rounded-full transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
              mobileSearchOpen ? 'text-[#9747FF] bg-[#9747FF]/10' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.06]'
            )}
            aria-label="Search"
            aria-expanded={mobileSearchOpen}
          >
            <Search className="w-[20px] h-[20px]" strokeWidth={1.9} />
          </button>

          {user ? (
            <>
              {renderUtilityIcon(NAV.messages, unreadMessages)}
              {renderUtilityIcon(NAV.notifications, unreadNotifications)}
              <div className="ml-[4px] lg:ml-2 lg:pl-3 lg:border-l border-gray-200 dark:border-gray-800">
                {renderAccountMenu()}
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleNavClick('/login')}
              className="ml-[4px] h-[44px] px-[18px] lg:px-6 rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
            >
              Sign in
            </button>
          )}
        </div>
      </div>

        {/* Expandable Mobile Search Interface */}
        {mobileSearchOpen && (
          <div className="lg:hidden">
          <div className="border-t border-gray-150 dark:border-[#2f3032] bg-white dark:bg-[#18191a] px-4 py-3 shadow-xs animate-in slide-in-from-top duration-200">
            <form onSubmit={handleMobileSearchSubmit} className="relative flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-gray-400" />
                <Input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search creators, skills, city, country..."
                  className="pl-11 pr-10 h-[48px] bg-gray-50/90 dark:bg-[#121212] border border-gray-200 dark:border-gray-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 rounded-[10px] text-[16px] focus-visible:ring-1 focus-visible:ring-[#9747FF] focus-visible:border-[#9747FF]"
                  value={mobileSearchQuery}
                  onChange={(e) => setMobileSearchQuery(e.target.value)}
                  autoFocus
                />
                {mobileSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setMobileSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-0.5 cursor-pointer"
                    aria-label="Clear search input"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <Button
                type="submit"
                size="sm"
                className="h-[48px] px-5 rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold shadow-none cursor-pointer shrink-0"
              >
                Search
              </Button>
              <button
                type="button"
                onClick={() => setMobileSearchOpen(false)}
                className="p-2 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors cursor-pointer shrink-0"
                aria-label="Close search"
              >
                <X className="w-5 h-5" />
              </button>
            </form>
            {recentSearches.length > 0 && (
              <div className="mt-2.5 pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
                <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> Recent:
                </span>
                {recentSearches.slice(0, 4).map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      setMobileSearchQuery(term);
                      executeSearch(term);
                    }}
                    className="min-h-[36px] text-[14px] bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 px-3 rounded-[10px] shrink-0 transition-colors cursor-pointer"
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
          </div>
          </div>
        )}
      </header>
  );
}
