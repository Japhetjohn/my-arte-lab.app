import type React from 'react';
import { AlertTriangle, BellRing, Check, Clock, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerTitle, DrawerDescription } from '@/components/ui/drawer';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import type { BookingWorkflowItem } from '@/lib/bookingWorkflow';
import {
  actionHref,
  bookingTiming,
  canCancel,
  escrowView,
  formatDate,
  priceForRole,
  statusView,
  type BookingRole,
  type StatusTone,
} from '@/lib/bookingStatus';

/** Two-ring status badge, same as the wallet's transaction sheet. */
const BADGE: Record<StatusTone, { outer: string; inner: string; Icon: typeof Check }> = {
  action: { outer: 'bg-[#9747FF]/15', inner: 'bg-[#9747FF]', Icon: BellRing },
  waiting: { outer: 'bg-amber-100 dark:bg-amber-500/15', inner: 'bg-amber-400', Icon: Clock },
  done: { outer: 'bg-emerald-100 dark:bg-emerald-500/15', inner: 'bg-emerald-500', Icon: Check },
  stopped: { outer: 'bg-gray-100 dark:bg-white/10', inner: 'bg-gray-400', Icon: X },
  alert: { outer: 'bg-red-100 dark:bg-red-500/15', inner: 'bg-red-500', Icon: AlertTriangle },
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 min-h-[48px] py-2">
      <span className="text-gray-500 dark:text-gray-400 shrink-0">{label}</span>
      <span className="min-w-0 text-right text-gray-900 dark:text-gray-100 font-medium truncate">{children}</span>
    </div>
  );
}

const BUTTON = 'w-full h-[52px] rounded-[12px] text-[16px] font-semibold inline-flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40';

interface Props {
  booking: BookingWorkflowItem | null;
  role: BookingRole;
  onClose: () => void;
  onCancel: (b: BookingWorkflowItem) => void;
}

/** Tap a booking: a short result-style sheet with one main action. Actions run on the booking page, as before. */
export function BookingDetailsSheet({ booking, role, onClose, onCancel }: Props) {
  const isMobile = useIsMobile();
  if (!booking) return null;

  const b = booking;
  const view = statusView(b, role);
  const price = priceForRole(b, role);
  const timing = bookingTiming(b);
  const escrow = escrowView(b, role);
  const other = role === 'client' ? b.creator : b.client;
  const otherName = other?.name || (role === 'client' ? 'Creator' : 'Client');
  const href = `/bookings/${b._id}`;
  const { outer, inner, Icon } = BADGE[view.tone] ?? BADGE.waiting;
  // Short date: no "Requested for", no year when it is this year.
  const year = ` ${new Date().getFullYear()}`;
  const dateText = (timing.text || (b.createdAt ? formatDate(b.createdAt) : '')).replace(/^Requested for /, '').split(year).join('');
  const showCancel = canCancel(b) && (role === 'client' || role === 'creator');

  const content = (
    <div className="flex flex-col h-full max-h-[90dvh] sm:max-h-[85vh] overflow-hidden text-gray-900 dark:text-gray-100">
      <div className="shrink-0 flex items-center justify-between pb-1">
        <h2 className="text-[20px] font-semibold truncate pr-2">{b.serviceTitle || 'Booking'}</h2>
        <button
          type="button"
          onClick={onClose}
          className="w-11 h-11 -mr-2 shrink-0 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pt-3 pb-2">
        <div className="flex flex-col items-center text-center pt-2 pb-4">
          <span aria-hidden="true" className={cn('w-[112px] h-[112px] rounded-full flex items-center justify-center', outer)}>
            <span className={cn('w-[76px] h-[76px] rounded-full flex items-center justify-center text-white', inner)}>
              <Icon className="w-9 h-9" strokeWidth={2.75} />
            </span>
          </span>
          <p data-testid="booking-detail-status" className="mt-5 text-[24px] leading-8 font-bold text-[#111827] dark:text-gray-50">
            {view.label}
          </p>
          <p className="mt-1 text-[17px] font-medium text-gray-600 dark:text-gray-300 tabular-nums">{price.value}</p>
        </div>

        <div className="px-1 text-[15px]">
          <Row label={role === 'client' ? 'Creator' : 'Client'}>{otherName}</Row>
          {dateText && <Row label="Date">{dateText}</Row>}
          <Row label="Payment">{escrow.label}</Row>
        </div>

        <div className="pt-6 flex flex-col gap-3">
          {view.action && (
            <a href={actionHref(b, view.action)} className={cn(BUTTON, 'bg-[#9747FF] hover:bg-[#8534f0] text-white')}>
              {view.actionLabel}
            </a>
          )}
          <a
            href={href}
            className={cn(
              BUTTON,
              view.action
                ? 'text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04] font-medium'
                : 'bg-[#9747FF] hover:bg-[#8534f0] text-white'
            )}
          >
            Open booking
          </a>
          {other?._id && (
            <a href={`/messages?user=${other._id}`} className={cn(BUTTON, 'h-[44px] text-[#9747FF] font-medium hover:bg-[#9747FF]/[0.06]')}>
              Message {otherName.split(' ')[0]}
            </a>
          )}
          {showCancel && (
            <button type="button" onClick={() => onCancel(b)} className={cn(BUTTON, 'h-[44px] text-red-600 font-medium hover:bg-red-50 dark:hover:bg-red-500/10')}>
              {role === 'creator' && b.status === 'pending' ? 'Cancel request' : 'Cancel booking'}
            </button>
          )}
        </div>
      </div>
      <div className="shrink-0 pb-[max(env(safe-area-inset-bottom,0px),16px)]" />
    </div>
  );

  if (isMobile) {
    return (
      <Drawer open onOpenChange={(open) => !open && onClose()} repositionInputs={false}>
        <DrawerContent className="bg-white dark:bg-[#1a1b1c] rounded-t-[24px] max-h-[90dvh] flex flex-col px-5 pt-3 pb-0 border-0 shadow-2xl focus:outline-none z-[150]">
          <DrawerTitle className="sr-only">Booking details</DrawerTitle>
          <DrawerDescription className="sr-only">Status and next step for this booking</DrawerDescription>
          {content}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="bg-white dark:bg-[#1a1b1c] rounded-[24px] max-h-[85vh] sm:max-w-[440px] flex flex-col p-6 pb-0 border-0 shadow-xl focus:outline-none z-[150]"
      >
        <DialogTitle className="sr-only">Booking details</DialogTitle>
        <DialogDescription className="sr-only">Status and next step for this booking</DialogDescription>
        {content}
      </DialogContent>
    </Dialog>
  );
}
