import { cn } from '@/lib/utils';
import type { StatusTone } from '@/lib/bookingStatus';

const TONE_PILL: Record<StatusTone, string> = {
  action: 'border-[#9747FF]/50 text-[#7a2ee6] dark:text-[#c39bff] bg-[#9747FF]/[0.06]',
  waiting: 'border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300',
  done: 'border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300',
  stopped: 'border-gray-200 dark:border-gray-800 text-gray-500 dark:text-gray-400',
  alert: 'border-rose-300 dark:border-rose-900 text-rose-700 dark:text-rose-300',
};

/** Booking status as text in a bordered label. Colour is secondary; the words carry the meaning. */
export function BookingStatusPill({ label, tone, className }: { label: string; tone: StatusTone; className?: string }) {
  return (
    <span className={cn('inline-flex items-center h-6 px-2 rounded-md border text-[12px] font-semibold whitespace-nowrap', TONE_PILL[tone], className)}>
      {label}
    </span>
  );
}
