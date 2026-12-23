import { TickCircle } from 'iconsax-reactjs';
import { cn } from '@/lib/utils';

import { BADGE_PLANS, type BadgePlanId } from '@/lib/badgePlans';

/** Pick a plan: one row each, the price on the right, the saving as a small purple tag. */
export function BadgePlanPicker({ value, onChange, disabled }: { value: BadgePlanId; onChange: (id: BadgePlanId) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Plan" className="flex flex-col gap-2" data-testid="badge-plans">
      {BADGE_PLANS.map((p) => {
        const on = p.id === value;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(p.id)}
            data-testid={`plan-${p.id}`}
            className={cn(
              'w-full min-h-[64px] px-4 rounded-[16px] border flex items-center gap-3 text-left cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-60',
              on ? 'border-[#9747FF] bg-[#9747FF]/[0.06]' : 'border-black/[0.09] dark:border-[#2f3336] hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
            )}
          >
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-2">
                <span className="text-[16px] font-semibold text-[#111827] dark:text-[#e7e9ea]">{p.label}</span>
                {p.savePercent > 0 && (
                  <span className="h-[22px] px-2 rounded-full bg-[#9747FF]/10 text-[#9747FF] text-[12px] font-semibold inline-flex items-center">Save {p.savePercent}%</span>
                )}
              </span>
              {p.months > 1 && (
                <span className="block mt-0.5 text-[13px] text-gray-500 dark:text-[#71767b]">
                  {Math.round((p.price / p.months) * 100) / 100} USDC a month
                </span>
              )}
            </span>
            <span className="text-[16px] font-semibold tabular-nums text-[#111827] dark:text-[#e7e9ea]">{p.price} USDC</span>
            <span className={cn('w-[22px] h-[22px] shrink-0 flex items-center justify-center', on ? 'text-[#9747FF]' : 'text-transparent')}>
              {on ? <TickCircle size={22} color="currentColor" variant="Bold" /> : <span className="w-[20px] h-[20px] rounded-full border-2 border-[#d5d8dd] dark:border-[#333639]" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
