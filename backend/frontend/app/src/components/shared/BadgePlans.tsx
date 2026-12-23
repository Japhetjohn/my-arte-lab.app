import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BADGE_PLANS, fmtPlanPrice, type BadgePlanId } from '@/lib/badgePlans';

const PER = { monthly: '/ month', half_year: '/ 6 months', yearly: '/ year' } as const;
const RENEWS = { monthly: 'Renews every month', half_year: 'Renews every 6 months', yearly: 'Renews every year' } as const;

/**
 * Pick a plan: one card each. Plan name and saving on top, the price large, how often it renews
 * underneath, and a purple check on the chosen card.
 */
export function BadgePlanPicker({ value, onChange, disabled }: { value: BadgePlanId; onChange: (id: BadgePlanId) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Plan" className="flex flex-col gap-3" data-testid="badge-plans">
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
              'relative w-full p-5 rounded-[24px] border-2 bg-white dark:bg-[#16181c] text-left cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-60',
              on ? 'border-[#9747FF]' : 'border-transparent shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:border-[#2f3336] dark:shadow-none'
            )}
          >
            <span className="flex items-center justify-between gap-3 min-h-[32px]">
              <span className="text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea]">{p.label}</span>
              {p.savePercent > 0 && (
                <span className="h-8 px-3 rounded-full bg-[#9747FF]/10 text-[#9747FF] text-[14px] font-semibold inline-flex items-center">
                  Save {p.savePercent}%
                </span>
              )}
            </span>
            <span className="mt-3 flex items-baseline gap-1.5">
              <span className="text-[34px] leading-none font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#e7e9ea]">{fmtPlanPrice(p.price)}</span>
              <span className="text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea]">USDC {PER[p.id]}</span>
            </span>
            <span className="mt-2 block pr-12 text-[14px] text-gray-500 dark:text-[#71767b]">
              {RENEWS[p.id]}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'absolute right-5 bottom-5 w-9 h-9 rounded-full flex items-center justify-center transition-colors',
                on ? 'bg-[#9747FF] text-white' : 'border-2 border-[#d5d8dd] dark:border-[#333639] text-transparent'
              )}
            >
              <Check size={18} strokeWidth={3} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
