import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** One tappable option in a wallet sheet: icon, label, optional badge. Tapping goes straight to the next step. */
export function MethodRow({
  icon,
  label,
  badge,
  disabled,
  onClick,
  testId,
}: {
  icon: ReactNode;
  label: string;
  badge?: string;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={cn(
        'w-full min-h-[64px] px-4 rounded-[16px] bg-gray-50 dark:bg-[#16181c] flex items-center gap-3.5 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
        disabled ? 'opacity-50 cursor-not-allowed' : 'hover:bg-[#9747FF]/[0.06] active:bg-[#9747FF]/10'
      )}
    >
      <span className="w-10 h-10 rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center shrink-0" aria-hidden="true">
        {icon}
      </span>
      <span className="flex-1 min-w-0 text-[16px] font-medium text-gray-900 dark:text-[#e7e9ea]">{label}</span>
      {badge ? (
        <span className="text-[12px] font-medium text-gray-500 bg-gray-200/70 dark:bg-[#26292d] px-2.5 py-0.5 rounded-full shrink-0 dark:text-[#71767b]">{badge}</span>
      ) : (
        <ChevronRight className="w-5 h-5 text-gray-400 shrink-0" aria-hidden="true" />
      )}
    </button>
  );
}
