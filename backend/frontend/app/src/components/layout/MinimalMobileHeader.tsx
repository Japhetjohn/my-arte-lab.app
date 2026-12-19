import { useState } from 'react';
import { PanelLeft } from 'lucide-react';
import { Drawer, DrawerContent, DrawerTitle, DrawerDescription } from '@/components/ui/drawer';
import { useAuth } from '@/contexts/AuthContext';
import { getAvatarUrl } from '@/lib/imageUrl';
import { cn } from '@/lib/utils';
import { MenuList } from './AppMenu';
import { useUnread } from './unread';
import { BrandLockup, Wordmark } from './Wordmark';

/**
 * The app header on every page (reference: Sendana).
 * Left: menu button (phones/tablets, or desktop pages without the left column) and the brand.
 * Right: the avatar, which opens Profile & Settings.
 */
export function AppHeader({ desktopSidebar = true }: { desktopSidebar?: boolean }) {
  const { user } = useAuth();
  const unread = useUnread();
  const [open, setOpen] = useState(false);
  const hasUnread = unread.messages + unread.notifications > 0;

  return (
    <div className="px-3 sm:px-4 lg:px-6 xl:px-8">
      <header className="max-w-7xl mx-auto h-[48px] mt-1 lg:mt-0 lg:h-[56px] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={hasUnread ? 'Open menu (new activity)' : 'Open menu'}
            data-testid="mobile-menu-trigger"
            className={cn(
              'relative w-[44px] h-[44px] -ml-[10px] flex items-center justify-center rounded-full text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
              desktopSidebar && 'lg:hidden'
            )}
          >
            <PanelLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
            {hasUnread && <span className="absolute top-[10px] right-[9px] w-2 h-2 rounded-full bg-[#9747FF] ring-2 ring-gray-50 dark:ring-[#121212]" aria-hidden="true" />}
          </button>
          <a href="/home" aria-label="MyArteLab home" className={cn('h-[44px] inline-flex items-center outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded', desktopSidebar && 'lg:pl-3')}>
            <Wordmark className="block text-[20px] lg:text-[22px]" />
          </a>
        </div>

        {user && (
          <a
            href="/profile"
            aria-label="Profile & Settings"
            className="w-[44px] h-[44px] -mr-[4px] flex items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
          >
            <img src={getAvatarUrl(user.avatar)} alt="" className="w-[36px] h-[36px] rounded-full object-cover border border-gray-200 dark:border-gray-700" />
          </a>
        )}

        <Drawer open={open} onOpenChange={setOpen} direction="left">
          <DrawerContent className="data-[vaul-drawer-direction=left]:w-[288px] data-[vaul-drawer-direction=left]:max-w-[85vw] data-[vaul-drawer-direction=left]:sm:max-w-[288px] data-[vaul-drawer-direction=left]:border-r-0 h-full rounded-none bg-white dark:bg-[#18191a] shadow-xl pt-[env(safe-area-inset-top)] pb-[max(16px,env(safe-area-inset-bottom))]">
            <DrawerTitle className="sr-only">Menu</DrawerTitle>
            <DrawerDescription className="sr-only">Go to another page</DrawerDescription>
            <div className="px-7 pt-6 pb-8">
              <BrandLockup />
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-4">
              <MenuList fill onNavigate={() => setOpen(false)} />
            </div>
          </DrawerContent>
        </Drawer>
      </header>
    </div>
  );
}

/** @deprecated kept for older imports; the header is now rendered once by App. */
export const MinimalMobileHeader = AppHeader;
