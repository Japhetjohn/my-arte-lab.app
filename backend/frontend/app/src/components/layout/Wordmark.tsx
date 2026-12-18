import { cn } from '@/lib/utils';

/** MyArteLab text wordmark: brand purple, set in the app font (Inter semibold, tight), like the reference wallet's header. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-sans font-semibold text-[#9747FF] leading-none tracking-tight select-none', className)}>
      MyArteLab
    </span>
  );
}
