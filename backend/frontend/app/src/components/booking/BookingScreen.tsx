import type React from 'react';
import { ArrowLeft, Check, Clock, Lock, X } from 'lucide-react';
import { ArrowRight2, Profile, type Icon } from 'iconsax-reactjs';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import type { StatusTone } from '@/lib/bookingStatus';
import { TONE_DOT, TONE_PILL, TONE_TEXT } from './bookingStyles';

/*
 * Building blocks for the bookings pages (reference: a clean booking-card UI kit):
 * bookings sit on the page background (no box), a hairline between the header, the booking and the buttons,
 * an outlined status pill, Inter, a few words.
 */

/** Status as a coloured dot + word (detail page). */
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
      className="rounded-full overflow-hidden bg-gray-200/70 dark:bg-[#16181c] shrink-0 flex items-center justify-center font-semibold text-gray-600 dark:text-[#e7e9ea]"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
    >
      {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : (name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function StatusPill({ tone, label, className }: { tone: StatusTone; label: string; className?: string }) {
  return (
    <span
      data-testid="booking-status"
      className={cn('inline-flex items-center h-[30px] px-3 rounded-full border text-[13px] font-medium whitespace-nowrap', TONE_PILL[tone], className)}
    >
      {label}
    </span>
  );
}

/** Photo of the other person as a rounded square, like the reference's property photo. */
export function Thumb({ src, name, size = 76 }: { src?: string; name?: string; size?: number }) {
  return (
    <span
      className="rounded-[16px] overflow-hidden bg-[#9747FF]/[0.08] shrink-0 flex items-center justify-center font-semibold text-[#9747FF]"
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
      <dt className="text-[13px] text-gray-500 dark:text-[#71767b]">{label}</dt>
      <dd className="mt-0.5 text-[15px] leading-snug font-medium text-[#111827] dark:text-[#e7e9ea] break-words">{value}</dd>
    </div>
  );
}

/**
 * One booking as a card: ID + status, a hairline, photo + title + person + two facts,
 * a hairline, then the buttons. `titleHref` makes the whole card open that page.
 */
export function BookingCard({
  refId,
  label,
  tone,
  statusLabel,
  title,
  person,
  photo,
  photoName,
  facts,
  titleHref,
  onOpen,
  footer,
  headingLevel = 2,
  testId = 'booking-card',
}: {
  refId?: string;
  /** Header text in place of "ID {refId}" (e.g. a category). */
  label?: React.ReactNode;
  tone: StatusTone;
  statusLabel: string;
  title: string;
  person: React.ReactNode;
  photo?: string;
  /** Name used for the photo's initial when there is no photo. */
  photoName?: string;
  facts: Array<[string, React.ReactNode]>;
  titleHref?: string;
  /** Makes the whole card open something (e.g. a details screen) instead of a link. */
  onOpen?: () => void;
  footer?: React.ReactNode;
  headingLevel?: 1 | 2;
  testId?: string;
}) {
  const H = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <article className="relative" data-testid={testId}>
      <div className="flex items-center justify-between gap-3 pb-3">
        <span className="text-[15px] text-[#111827] dark:text-[#e7e9ea] truncate">{label ?? `ID ${refId}`}</span>
        <StatusPill tone={tone} label={statusLabel} />
      </div>
      <div className="flex items-start gap-4">
        <Thumb src={photo} name={photoName || (typeof person === 'string' ? person : title)} />
        <div className="flex-1 min-w-0">
          <H className="text-[18px] leading-snug font-semibold text-[#111827] dark:text-[#e7e9ea] line-clamp-2 break-words">
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="text-left cursor-pointer outline-none after:absolute after:inset-0 after:content-[''] after:rounded-[12px] focus-visible:after:ring-2 focus-visible:after:ring-[#9747FF]/40"
              >
                {title}
              </button>
            ) : titleHref ? (
              <a
                href={titleHref}
                className="outline-none after:absolute after:inset-0 after:content-[''] after:rounded-[12px] focus-visible:after:ring-2 focus-visible:after:ring-[#9747FF]/40"
              >
                {title}
              </a>
            ) : (
              title
            )}
          </H>
          <p className="mt-1 flex items-center gap-1.5 text-[14px] text-gray-500 dark:text-[#71767b] min-w-0">
            <Profile size={16} color="currentColor" variant="Linear" className="shrink-0" />
            <span className="truncate flex items-center gap-1">{person}</span>
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
            {facts.map(([k, v]) => (
              <Fact key={k} label={k} value={v} />
            ))}
          </dl>
        </div>
      </div>
      {footer && <div className="relative z-10 pt-4">{footer}</div>}
    </article>
  );
}

/** One row: icon, label, optional value, chevron. */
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
      <I size={22} color="currentColor" variant="Linear" className={cn('shrink-0', danger ? 'text-red-600' : 'text-[#111827] dark:text-[#e7e9ea]')} />
      <span className={cn('flex-1 min-w-0 truncate text-[16px]', danger ? 'text-red-600' : 'text-[#111827] dark:text-[#e7e9ea]')}>{label}</span>
      {value != null && <span className="min-w-0 max-w-[55%] truncate text-[15px] text-gray-500 dark:text-[#71767b]">{value}</span>}
      {trailing}
      {chevron && !danger && <ArrowRight2 size={18} color="currentColor" variant="Linear" className="shrink-0 text-[#111827] dark:text-[#e7e9ea]" />}
    </>
  );
  const cls = 'w-full min-h-[60px] flex items-center gap-4 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded-[8px]';
  if (href) {
    return (
      <a href={href} className={cls} data-testid={testId} target={/^https?:/.test(href) ? '_blank' : undefined} rel={/^https?:/.test(href) ? 'noopener noreferrer' : undefined}>
        {inner}
      </a>
    );
  }
  if (!onClick) {
    return (
      <div className={cn(cls, 'cursor-default')} data-testid={testId}>
        {inner}
      </div>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cls} data-testid={testId}>
      {inner}
    </button>
  );
}

/**
 * A step of a booking (pay, submit work, review, read the brief, a result...):
 * a full page on phones (back arrow, content, buttons pinned at the bottom), a popup on desktop.
 * `center` puts the content in the middle of the page (result screens).
 */
export function ActionScreen({
  open,
  onClose,
  title,
  children,
  footer,
  busy = false,
  center = false,
  wide = false,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  busy?: boolean;
  center?: boolean;
  /** Desktop only: a wider popup for side-by-side content (e.g. plans). Phones are full screen anyway. */
  wide?: boolean;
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
          'flex flex-col gap-0 border-0 bg-white dark:bg-black focus:outline-none',
          isMobile
            ? 'top-0 left-0 translate-x-0 translate-y-0 w-full max-w-none sm:max-w-none h-[100dvh] rounded-none p-0 shadow-none bg-gray-50 dark:bg-black data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100'
            : wide
              ? 'sm:max-w-[960px] w-[calc(100vw-48px)] max-h-[90vh] rounded-[28px] p-8 pb-0'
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
                className="w-[44px] h-[44px] -ml-[6px] flex items-center justify-center rounded-full outline-none text-gray-800 dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <ArrowLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
              </button>
              {title && <h2 className="text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea] truncate">{title}</h2>}
            </div>
          </div>
        ) : (
          (title || !center) && (
            <div className="shrink-0 flex items-center justify-between pb-1">
              <h2 className="text-[20px] font-semibold text-[#111827] dark:text-[#e7e9ea] truncate pr-2">{title}</h2>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="w-11 h-11 -mr-2 shrink-0 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-[#16181c] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          )
        )}
        <div
          className={cn(
            'flex-1 min-h-0 overflow-y-auto overscroll-contain',
            isMobile ? 'px-5 pt-2 pb-4' : 'pt-3 pb-4',
            isMobile && center && 'flex flex-col justify-center'
          )}
        >
          {children}
        </div>
        {footer ? (
          <div
            className={cn(
              'shrink-0 flex flex-col gap-2',
              isMobile ? 'px-5 pt-2 pb-[max(20px,env(safe-area-inset-bottom))]' : wide ? 'pt-4 pb-8 items-center [&>*]:w-full [&>*]:max-w-[360px]' : 'pt-2 pb-6'
            )}
          >
            {footer}
          </div>
        ) : (
          <div className={cn('shrink-0', isMobile ? 'pb-[env(safe-area-inset-bottom)]' : 'pb-6')} />
        )}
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

/** Result body (reference: "Booking Success!"): round badge, bold title, one centred line. */
export function ResultView({ tone, title, line }: { tone: ResultTone; title: string; line?: string }) {
  const { outer, inner, Icon } = RESULT_BADGE[tone];
  return (
    <div className="flex flex-col items-center text-center pt-2" data-testid="booking-result">
      <span aria-hidden="true" className={cn('w-[104px] h-[104px] rounded-full flex items-center justify-center', outer)}>
        <span className={cn('w-[70px] h-[70px] rounded-full flex items-center justify-center text-white', inner)}>
          <Icon className="w-8 h-8" strokeWidth={3} />
        </span>
      </span>
      <p className="mt-6 text-[24px] leading-8 font-bold text-[#111827] dark:text-[#e7e9ea]">{title}</p>
      {line && <p className="mt-2 max-w-[320px] text-[15px] leading-relaxed text-gray-500 dark:text-[#71767b]">{line}</p>}
    </div>
  );
}

/** A step flow's own full page on phones (wallet flows): white page, safe areas, no sheet. */
export const FULL_PAGE_SHEET =
  'top-0 left-0 translate-x-0 translate-y-0 w-full max-w-none sm:max-w-none h-[100dvh] rounded-none px-5 pt-[max(8px,env(safe-area-inset-top))] pb-0 shadow-none border-0 bg-white dark:bg-black flex flex-col gap-0 data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100 focus:outline-none';

/** Small error line for action screens. */
export function ErrorLine({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mt-4 p-3 rounded-[14px] bg-red-50 dark:bg-red-950/40 text-[14px] text-red-700 dark:text-red-300">
      {children}
    </p>
  );
}
