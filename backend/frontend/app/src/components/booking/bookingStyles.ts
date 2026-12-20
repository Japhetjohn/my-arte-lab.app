import type { StatusTone } from '@/lib/bookingStatus';

/* Shared classes for the bookings pages. */

export const PRIMARY_BUTTON =
  'w-full h-[52px] rounded-[12px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[16px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
export const SECONDARY_BUTTON =
  'w-full h-[52px] rounded-[12px] bg-white dark:bg-[#18191a] border border-[#d5d8dd] dark:border-[#2f3032] text-[16px] font-medium text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04] inline-flex items-center justify-center gap-2 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
export const DANGER_BUTTON =
  'w-full h-[52px] rounded-[12px] bg-red-600 hover:bg-red-700 text-white text-[16px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
export const TEXT_BUTTON =
  'w-full h-[44px] rounded-[12px] text-[15px] font-medium inline-flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-50 transition-colors';

/** Status colours, the same family as the wallet's activity list. */
export const TONE_TEXT: Record<StatusTone, string> = {
  action: 'text-[#7a2fe0] dark:text-[#b17cff]',
  waiting: 'text-amber-700 dark:text-amber-400',
  done: 'text-emerald-700 dark:text-emerald-400',
  stopped: 'text-gray-500 dark:text-gray-400',
  alert: 'text-red-600 dark:text-red-400',
};
/** Outlined status pill (reference: Active / Completed / Cancelled). */
export const TONE_PILL: Record<StatusTone, string> = {
  action: 'border-[#9747FF]/70 text-[#7a2fe0] dark:text-[#b17cff]',
  waiting: 'border-amber-400 text-amber-700 dark:text-amber-400',
  done: 'border-emerald-500/70 text-emerald-700 dark:text-emerald-400',
  stopped: 'border-red-300 text-red-600 dark:text-red-400',
  alert: 'border-red-400 text-red-600 dark:text-red-400',
};

/** Smaller paired buttons for card footers. */
/** X-style card edge: a hairline outline, same background inside and out. */
export const CARD_OUTLINE = 'rounded-[16px] border border-black/[0.09] dark:border-white/[0.13] p-4';

export const CARD_PRIMARY =
  'h-[48px] px-3 whitespace-nowrap rounded-[12px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold inline-flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-50 transition-colors';
export const CARD_SECONDARY =
  'h-[48px] px-3 whitespace-nowrap rounded-[12px] bg-white dark:bg-transparent border border-[#d5d8dd] dark:border-[#2f3032] text-[15px] font-medium text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04] inline-flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-50 transition-colors';

export const TONE_DOT: Record<StatusTone, string> = {
  action: 'bg-[#9747FF]',
  waiting: 'bg-amber-500',
  done: 'bg-emerald-500',
  stopped: 'bg-gray-400',
  alert: 'bg-red-500',
};
