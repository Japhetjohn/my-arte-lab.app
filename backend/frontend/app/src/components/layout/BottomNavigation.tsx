import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { PRIMARY_NAV, visibleNav } from './navConfig';

interface BottomNavigationProps {
  currentPath: string;
}

/**
 * Mobile primary navigation. Same destinations, labels and active state as the
 * desktop sidebar; Messages, Notifications and the account menu sit in the top bar.
 * Sizes are in px because the root font-size drops to 14px on small screens.
 */
export function BottomNavigation({ currentPath }: BottomNavigationProps) {
  const { user } = useAuth();

  return (
    <nav
      aria-label="Primary"
      className="fixed bottom-0 left-0 right-0 z-30 lg:hidden bg-white/95 dark:bg-[#18191a]/95 backdrop-blur border-t border-gray-200 dark:border-[#2f3032] pb-[env(safe-area-inset-bottom)] transition-colors"
    >
      <div className="flex items-stretch justify-around h-[72px] max-w-lg mx-auto">
        {visibleNav(PRIMARY_NAV, !!user).map((item) => {
          const Icon = item.icon;
          const active = item.isActive(currentPath);

          return (
            <a
              key={item.path}
              href={item.path}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex-1 min-w-0 flex flex-col items-center justify-center gap-[4px] transition-colors outline-none focus-visible:bg-gray-100 dark:focus-visible:bg-white/5',
                active ? 'text-[#9747FF]' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
              )}
            >
              <span
                className={cn(
                  'flex items-center justify-center w-[56px] h-[32px] rounded-full transition-colors',
                  active && 'bg-[#9747FF]/10'
                )}
              >
                <Icon className="w-[24px] h-[24px]" strokeWidth={active ? 2.25 : 1.9} />
              </span>
              <span className="text-[12px] leading-none tracking-[-0.01em] whitespace-nowrap font-medium">
                {item.label}
              </span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
