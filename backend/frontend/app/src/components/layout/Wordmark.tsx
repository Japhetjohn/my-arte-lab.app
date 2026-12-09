import { cn } from '@/lib/utils';

/** MyArteLab text wordmark: brand purple in the display face used on the auth pages. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-display font-semibold text-[#9747FF] leading-none tracking-[0.005em] select-none', className)}>
      MyArteLab
    </span>
  );
}
