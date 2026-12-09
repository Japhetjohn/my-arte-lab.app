import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { PRIMARY_NAV, visibleNav } from './navConfig';

interface SidebarNavProps {
  className?: string;
}

/**
 * Primary desktop navigation, rendered inside each page's left column.
 * The one shared implementation: labels, icons and active state come from navConfig.
 */
export function SidebarNav({ className }: SidebarNavProps) {
  const { user } = useAuth();
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  return (
    <nav aria-label="Primary" className={cn('space-y-1.5', className)}>
      {visibleNav(PRIMARY_NAV, !!user).map((item) => {
        const Icon = item.icon;
        const active = item.isActive(pathname);
        return (
          <a
            key={item.path}
            href={item.path}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-3.5 h-[52px] px-4 rounded-[10px] text-[16px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
              active
                ? 'bg-[#9747FF]/10 text-[#9747FF] font-semibold'
                : 'text-gray-600 dark:text-gray-300 font-medium hover:bg-gray-100 dark:hover:bg-white/[0.05] hover:text-gray-900 dark:hover:text-white'
            )}
          >
            <Icon
              className={cn('w-[22px] h-[22px] shrink-0', active ? 'text-[#9747FF]' : 'text-gray-400 dark:text-gray-500')}
              strokeWidth={active ? 2.25 : 2}
            />
            <span>{item.label}</span>
          </a>
        );
      })}
    </nav>
  );
}
