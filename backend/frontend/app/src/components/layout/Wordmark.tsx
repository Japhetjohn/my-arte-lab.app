import { cn } from '@/lib/utils';

/** MyArteLab text wordmark in the header: brand purple, Inter semibold, tight. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-sans font-semibold text-[#9747FF] leading-none tracking-tight select-none whitespace-nowrap', className)}>
      MyArteLab
    </span>
  );
}

/** Brand lockup for the open side menu (and auth pages): the purple mark beside the name. */
export function BrandLockup({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <img src="/brand/logo-mark.png" alt="" aria-hidden="true" className="h-8 w-auto select-none" draggable={false} />
      <span className="text-[22px] font-semibold tracking-tight leading-none text-[#111827] dark:text-[#e7e9ea] whitespace-nowrap">MyArteLab</span>
    </span>
  );
}
