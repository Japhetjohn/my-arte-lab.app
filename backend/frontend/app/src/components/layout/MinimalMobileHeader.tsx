import { useState } from 'react';
import { PanelLeft, LogOut } from 'lucide-react';
import { Drawer, DrawerContent, DrawerTitle, DrawerDescription } from '@/components/ui/drawer';
import { useAuth } from '@/contexts/AuthContext';
import { getAvatarUrl } from '@/lib/imageUrl';
import { cn } from '@/lib/utils';
import { NAV, PRIMARY_NAV, visibleNav } from './navConfig';
import { Wordmark } from './Wordmark';

const MENU = [...PRIMARY_NAV, NAV.messages, NAV.notifications, NAV.profile];

/**
 * Bare mobile header for simplified pages: one menu icon (opens a slide-up menu
 * with every destination), the wordmark, and the avatar. Replaces the full top bar
 * and the bottom navigation on those pages, below the lg breakpoint only.
 */
export function MinimalMobileHeader() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  return (
    <div className="flex items-center justify-between h-[48px]">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          data-testid="mobile-menu-trigger"
          className="w-[44px] h-[44px] -ml-[10px] flex items-center justify-center rounded-full text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
        >
          <PanelLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
        </button>
        <Wordmark className="text-[24px]" />
      </div>
      <a
        href="/profile"
        aria-label="Profile & Settings"
        className="w-[44px] h-[44px] -mr-[4px] flex items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
      >
        <img src={getAvatarUrl(user?.avatar)} alt="" className="w-[36px] h-[36px] rounded-full object-cover border border-gray-200 dark:border-gray-700" />
      </a>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="pb-[calc(12px+env(safe-area-inset-bottom))]">
          <DrawerTitle className="sr-only">Menu</DrawerTitle>
          <DrawerDescription className="sr-only">Go to another page</DrawerDescription>
          <nav aria-label="Menu" className="px-3 pt-3 flex flex-col">
            {visibleNav(MENU, !!user).map((item) => {
              const Icon = item.icon;
              const active = item.isActive(pathname);
              return (
                <a
                  key={item.path}
                  href={item.path}
                  onClick={() => setOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-4 min-h-[52px] px-3 rounded-[12px] text-[16px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
                    active ? 'bg-[#9747FF]/10 text-[#9747FF]' : 'text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04]'
                  )}
                >
                  <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.25 : 1.9} />
                  {item.label}
                </a>
              );
            })}
            {user && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  logout();
                }}
                className="mt-1 flex items-center gap-4 min-h-[52px] px-3 rounded-[12px] text-[16px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-red-400/40"
              >
                <LogOut className="w-[22px] h-[22px]" strokeWidth={1.9} />
                Log out
              </button>
            )}
          </nav>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
