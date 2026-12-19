import { cn } from '@/lib/utils';

/** MyArteLab text wordmark: Inter semibold, tight, like Sendana's header name. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-sans font-semibold text-[#111827] dark:text-gray-100 leading-none tracking-[-0.5px] select-none whitespace-nowrap', className)}>
      MyArteLab
    </span>
  );
}

/** Brand lockup: the purple mark (transparent) beside the name. Used in the header and the side menu. */
export function BrandLockup({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <img src="/brand/logo-mark.png" alt="" aria-hidden="true" className="h-[26px] w-auto select-none" draggable={false} />
      <Wordmark className="text-[20px]" />
    </span>
  );
}
