import type React from 'react';
import { ArrowLeft, Check, Clock, Lock, X } from 'lucide-react';
import { ArrowRight2, type Icon } from 'iconsax-reactjs';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import type { StatusTone } from '@/lib/bookingStatus';
import { TONE_DOT, TONE_TEXT } from './bookingStyles';

/*
 * Building blocks for the bookings pages, in the wallet's style:
 * content sits on the page background, no boxes or divider lines, Inter, a few words.
 */

export function StatusDot({ tone, label, className }: { tone: StatusTone; label: string; className?: string }) {
  return (
    <span data-testid="booking-status" className={cn('inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap', TONE_TEXT[tone], className)}>
      <span aria-hidden="true" className={cn('w-1.5 h-1.5 rounded-full', TONE_DOT[tone])} />
      {label}
    </span>
  );
}

export function Avatar({ src, name, size = 64 }: { src?: string; name?: string; size?: number }) {
  return (
    <span
      className="rounded-full overflow-hidden bg-gray-200/70 dark:bg-gray-800 shrink-0 flex items-center justify-center font-semibold text-gray-600 dark:text-gray-300"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
    >
      {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : (name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** Label over value, like Check in / Check out. */
export function Fact({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-[13px] text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-medium text-[#111827] dark:text-gray-100 truncate">{value}</dd>
    </div>
  );
}

/** One tappable row: icon, label, optional value, chevron. No lines between rows. */
export function MenuRow({
  icon: I,
  label,
  value,
  onClick,
  href,
  danger = false,
  chevron = true,
  testId,
  trailing,
}: {
  icon: Icon;
  label: string;
  value?: React.ReactNode;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
  chevron?: boolean;
  testId?: string;
  trailing?: React.ReactNode;
}) {
  const inner = (
    <>
      <I size={22} color="currentColor" variant="Linear" className={cn('shrink-0', danger ? 'text-red-600' : 'text-[#414651] dark:text-gray-300')} />
      <span className={cn('flex-1 min-w-0 truncate text-[16px]', danger ? 'text-red-600' : 'text-[#111827] dark:text-gray-100')}>{label}</span>
      {value != null && <span className="min-w-0 max-w-[55%] truncate text-[15px] text-gray-500 dark:text-gray-400">{value}</span>}
      {trailing}
      {chevron && !danger && <ArrowRight2 size={18} color="currentColor" variant="Linear" className="shrink-0 text-gray-400" />}
    </>
  );
  const cls =
    'w-full min-h-[56px] -mx-2 px-2 flex items-center gap-4 text-left rounded-[12px] hover:bg-white dark:hover:bg-white/[0.04] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40';
  if (href) {
    return (
      <a href={href} className={cls} style={{ width: 'calc(100% + 16px)' }} data-testid={testId}>
        {inner}
      </a>
    );
  }
  if (!onClick) {
    return (
      <div className={cn(cls, 'cursor-default hover:bg-transparent')} style={{ width: 'calc(100% + 16px)' }} data-testid={testId}>
        {inner}
      </div>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cls} style={{ width: 'calc(100% + 16px)' }} data-testid={testId}>
      {inner}
    </button>
  );
}

/**
 * A step of a booking (pay, submit work, review, read the brief...):
 * a popup on desktop, a full screen on phones.
 */
export function ActionScreen({
  open,
  onClose,
  title,
  children,
  footer,
  busy = false,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  busy?: boolean;
  testId?: string;
}) {
  const isMobile = useIsMobile();
  const close = () => !busy && onClose();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        data-testid={testId}
        // One screen replaces another (e.g. Pay -> result): focus moving between them must not close the new one.
        onFocusOutside={(e) => e.preventDefault()}
        className={cn(
          'flex flex-col gap-0 border-0 bg-white dark:bg-[#1a1b1c] focus:outline-none',
          isMobile
            ? 'top-0 left-0 translate-x-0 translate-y-0 w-full max-w-none sm:max-w-none h-[100dvh] rounded-none p-0 shadow-none bg-gray-50 dark:bg-[#121212] data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100'
            : 'sm:max-w-[440px] max-h-[85vh] rounded-[24px] p-6 pb-0'
        )}
      >
        <DialogTitle className="sr-only">{title || 'Done'}</DialogTitle>
        {isMobile ? (
          <div className="shrink-0 pt-[env(safe-area-inset-top)] px-3">
            <div className="h-[56px] flex items-center gap-2">
              <button
                type="button"
                onClick={close}
                aria-label="Back"
                className="w-[44px] h-[44px] -ml-[6px] flex items-center justify-center rounded-full text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <ArrowLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
              </button>
              {title && <h2 className="text-[18px] font-semibold text-[#111827] dark:text-gray-50 truncate">{title}</h2>}
            </div>
          </div>
        ) : (
          <div className="shrink-0 flex items-center justify-between pb-1">
            <h2 className="text-[20px] font-semibold text-[#111827] dark:text-gray-50 truncate pr-2">{title}</h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="w-11 h-11 -mr-2 shrink-0 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        )}
        <div className={cn('flex-1 min-h-0 overflow-y-auto overscroll-contain', isMobile ? 'px-5 pt-2 pb-6' : 'pt-3 pb-4')}>{children}</div>
        {footer && (
          <div className={cn('shrink-0 flex flex-col gap-2', isMobile ? 'px-5 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]' : 'pt-2 pb-6')}>{footer}</div>
        )}
        {!footer && !isMobile && <div className="shrink-0 pb-6" />}
      </DialogContent>
    </Dialog>
  );
}

export type ResultTone = 'success' | 'escrow' | 'waiting';

const RESULT_BADGE: Record<ResultTone, { outer: string; inner: string; Icon: typeof Check }> = {
  success: { outer: 'bg-emerald-100 dark:bg-emerald-500/15', inner: 'bg-emerald-500', Icon: Check },
  escrow: { outer: 'bg-[#9747FF]/15', inner: 'bg-[#9747FF]', Icon: Lock },
  waiting: { outer: 'bg-amber-100 dark:bg-amber-500/15', inner: 'bg-amber-400', Icon: Clock },
};

/** Result screen body: big two-ring badge, bold title, one short line. */
export function ResultView({ tone, title, line }: { tone: ResultTone; title: string; line?: string }) {
  const { outer, inner, Icon } = RESULT_BADGE[tone];
  return (
    <div className="flex flex-col items-center text-center pt-8 pb-4" data-testid="booking-result">
      <span aria-hidden="true" className={cn('w-[112px] h-[112px] rounded-full flex items-center justify-center', outer)}>
        <span className={cn('w-[76px] h-[76px] rounded-full flex items-center justify-center text-white', inner)}>
          <Icon className="w-9 h-9" strokeWidth={3} />
        </span>
      </span>
      <p className="mt-6 text-[24px] leading-8 font-bold text-[#111827] dark:text-gray-50">{title}</p>
      {line && <p className="mt-2 px-4 text-[15px] text-gray-500 dark:text-gray-400">{line}</p>}
    </div>
  );
}

/** Small error line for action screens. */
export function ErrorLine({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mt-4 p-3 rounded-[14px] bg-red-50 dark:bg-red-950/40 text-[14px] text-red-700 dark:text-red-300">
      {children}
    </p>
  );
}
