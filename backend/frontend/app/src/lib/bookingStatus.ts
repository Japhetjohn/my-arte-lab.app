/**
 * Booking status, next step, escrow and price presentation — one source for the list and the detail page.
 *
 * Mirrors the server workflow (backend/src/controllers/bookingController.js, services/bookingService.js):
 *   pending ──accept──▶ awaiting_payment ──pay (escrow)──▶ confirmed ──submit──▶ delivered ──approve──▶ completed
 *      │  └─counter offer (client accepts → awaiting_payment, declines → stays pending)      │
 *      └─decline/cancel──▶ cancelled                          delivered ──request revision──▶ in_progress ──submit──▶ delivered
 *   delivered ──dispute (client)──▶ disputed ──admin refund──▶ cancelled (refunded)
 * paymentStatus: pending (nothing charged) → paid (held in escrow) → released | refunded.
 * Nothing here changes state; it only describes what the server reports.
 */
import { formatCategory } from '@/lib/formatCategory';

export type BookingRole = 'client' | 'creator' | 'viewer';
export type StatusTone = 'action' | 'waiting' | 'done' | 'stopped' | 'alert';
/** What the primary button does. Each maps to an action the server permits for that role and status. */
export type NextAction = 'respond' | 'review-counter' | 'fund' | 'submit' | 'review-delivery' | 'leave-review';

export interface BookingLike {
  _id: string;
  status: string;
  paymentStatus?: string;
  /** Network fee the client paid inside the payment transaction. */
  networkFee?: number;
  amount: number;
  currency?: string;
  platformCommission?: number;
  platformFee?: number;
  creatorAmount?: number;
  startDate?: string;
  endDate?: string;
  createdAt?: string;
  completedAt?: string;
  cancellationReason?: string;
  category?: string;
  counterProposal?: { amount?: number; creatorAmount?: number; platformFee?: number; applied?: boolean } | null;
  revisionRequests?: unknown[];
  review?: { rating?: number } | null;
  client?: { _id?: string; id?: string; name?: string } | null;
  creator?: { _id?: string; id?: string; name?: string } | null;
}

export interface StatusView {
  label: string;
  tone: StatusTone;
  /** One sentence: what happens next, from this person's point of view. */
  next: string;
  action?: NextAction;
  actionLabel?: string;
}

const idOf = (p?: { _id?: string; id?: string } | null) => String(p?._id || p?.id || '');
const first = (name?: string) => (name || '').split(' ')[0] || '';

export function bookingRole(b: BookingLike, userId?: string | null): BookingRole {
  if (!userId) return 'viewer';
  if (idOf(b.client) === String(userId)) return 'client';
  if (idOf(b.creator) === String(userId)) return 'creator';
  return 'viewer';
}

export const hasActiveCounter = (b: BookingLike) =>
  !!(b.counterProposal && b.counterProposal.amount && !b.counterProposal.applied && ['pending', 'awaiting_payment'].includes(b.status));

export const isRevision = (b: BookingLike) => b.status === 'in_progress' && (b.revisionRequests?.length || 0) > 0;

export function formatMoney(amount: number | undefined, currency = 'USDC'): string {
  const n = Number(amount) || 0;
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`;
}

/** Exact amount (up to 6 decimals) for totals that include a network fee, so nothing is rounded away. */
export function formatExactMoney(amount: number | undefined, currency = 'USDC'): string {
  const n = Math.round((Number(amount) || 0) * 1e6) / 1e6;
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 6 })} ${currency}`;
}

/** Fee split as recorded on the booking (falls back to the commission rate only if a field is missing). */
export function priceBreakdown(b: BookingLike, amount = b.amount) {
  const rate = b.platformCommission ?? 10;
  const usingCounter = amount !== b.amount;
  const fee = usingCounter
    ? b.counterProposal?.platformFee ?? (amount * rate) / 100
    : b.platformFee ?? (amount * rate) / 100;
  const net = usingCounter ? b.counterProposal?.creatorAmount ?? amount - fee : b.creatorAmount ?? amount - fee;
  return { total: amount, fee: Math.round(fee * 100) / 100, net: Math.round(net * 100) / 100, rate };
}

/** The amount relevant to this person: what the client pays, or what the creator receives. */
export function priceForRole(b: BookingLike, role: BookingRole): { label: string; value: string; detail?: string } {
  const cur = b.currency || 'USDC';
  const p = priceBreakdown(b);
  if (role === 'creator') {
    return { label: 'You receive', value: formatMoney(p.net, cur), detail: `${formatMoney(p.total, cur)} minus ${p.rate}% platform fee` };
  }
  if (role === 'client') {
    const fee = Number(b.networkFee) || 0;
    // Once paid, show what actually left the balance: the price plus the network fee in the same transaction.
    if ((b.paymentStatus === 'paid' || b.paymentStatus === 'released') && fee > 0) return { label: 'You paid', value: formatExactMoney(p.total + fee, cur) };
    return { label: 'You pay', value: formatMoney(p.total, cur) };
  }
  return { label: 'Price', value: formatMoney(p.total, cur) };
}

export function statusView(b: BookingLike, role: BookingRole): StatusView {
  const other = role === 'client' ? first(b.creator?.name) || 'The creator' : first(b.client?.name) || 'The client';
  const cur = b.currency || 'USDC';

  if (hasActiveCounter(b)) {
    const amt = formatMoney(b.counterProposal!.amount, cur);
    return role === 'client'
      ? { label: 'New price proposed', tone: 'action', next: `${other} proposed ${amt}. Accept or decline it to continue.`, action: 'review-counter', actionLabel: 'Review offer' }
      : { label: 'Counter offer sent', tone: 'waiting', next: `Waiting for ${other} to accept or decline ${amt}.` };
  }

  switch (b.status) {
    case 'pending':
      return role === 'creator'
        ? { label: 'New request', tone: 'action', next: 'Accept, decline or suggest a different price.', action: 'respond', actionLabel: 'Respond' }
        : { label: 'Request sent', tone: 'waiting', next: `Waiting for ${other} to respond. Nothing is charged until you fund escrow.` };
    case 'awaiting_payment':
      return role === 'client'
        ? { label: 'Payment needed', tone: 'action', next: 'Fund escrow so work can start. The money is held until you approve the delivery.', action: 'fund', actionLabel: 'Fund escrow' }
        : { label: 'Awaiting payment', tone: 'waiting', next: `Accepted. Work starts once ${other} funds escrow.` };
    case 'confirmed':
    case 'in_progress':
      if (isRevision(b)) {
        return role === 'creator'
          ? { label: 'Revision requested', tone: 'action', next: 'The client asked for changes. Payment stays in escrow.', action: 'submit', actionLabel: 'Submit revision' }
          : { label: 'Revision requested', tone: 'waiting', next: `Waiting for ${other} to send the revised work. Payment stays in escrow.` };
      }
      return role === 'creator'
        ? { label: 'In progress', tone: 'action', next: 'Payment is held in escrow. Submit your work when it is ready.', action: 'submit', actionLabel: 'Submit work' }
        : { label: 'In progress', tone: 'waiting', next: `Payment is held in escrow while ${other} works on it.` };
    case 'delivered':
      return role === 'client'
        ? { label: 'Ready for review', tone: 'action', next: 'Approve to release payment, or ask for a revision.', action: 'review-delivery', actionLabel: 'Review delivery' }
        : { label: 'Delivered', tone: 'waiting', next: `Waiting for ${other} to approve. Payment stays in escrow until then.` };
    case 'completed': {
      const released = b.paymentStatus === 'released';
      const paidOut = role === 'creator' ? `Payment released to your wallet.` : `Payment released to ${other}.`;
      const next = released ? paidOut : b.paymentStatus === 'paid' ? 'Completed. The payment release has not been recorded yet.' : 'Completed.';
      if (role === 'client' && !b.review?.rating) {
        return { label: 'Completed', tone: 'done', next, action: 'leave-review', actionLabel: 'Leave a review' };
      }
      return { label: 'Completed', tone: 'done', next };
    }
    case 'cancelled': {
      const money =
        b.paymentStatus === 'refunded'
          ? role === 'client' ? 'Your payment was refunded to your wallet.' : 'The payment was refunded to the client.'
          : 'No payment was taken.';
      return { label: 'Cancelled', tone: 'stopped', next: b.cancellationReason ? `${b.cancellationReason.replace(/[.\s]+$/, '')}. ${money}` : money };
    }
    case 'disputed':
      return {
        label: 'Disputed',
        tone: 'alert',
        next:
          b.paymentStatus === 'paid'
            ? 'MyArteLab support is reviewing this booking. Payment stays in escrow until it is resolved.'
            : 'MyArteLab support is reviewing this booking.',
      };
    default:
      return { label: formatCategory(b.status), tone: 'waiting', next: '' };
  }
}

/** Where the money is, from the server's paymentStatus. */
export function escrowView(b: BookingLike, role: BookingRole): { label: string; detail: string } {
  const cur = b.currency || 'USDC';
  const p = priceBreakdown(b);
  switch (b.paymentStatus) {
    case 'paid':
      return {
        label: 'Held in escrow',
        detail:
          role === 'creator'
            ? `${formatMoney(p.total, cur)} is held. ${formatMoney(p.net, cur)} is released to you when the client approves your work.`
            : `${formatMoney(p.total, cur)} is reserved from your wallet. It is released to the creator only when you approve the work.`,
      };
    case 'released':
      return {
        label: 'Released',
        detail:
          role === 'creator'
            ? `${formatMoney(p.net, cur)} was paid into your wallet (${formatMoney(p.fee, cur)} platform fee).`
            : `${formatMoney(p.total, cur)} was released to the creator.`,
      };
    case 'refunded':
      return { label: 'Refunded', detail: `${formatMoney(p.total, cur)} was returned to the client's wallet.` };
    case 'failed':
      return { label: 'Payment failed', detail: 'The escrow payment did not go through. Nothing was charged.' };
    default:
      return {
        label: 'Not funded',
        detail:
          b.status === 'cancelled'
            ? 'Nothing was charged.'
            : role === 'client'
              ? 'Nothing has been charged yet. You fund escrow after the creator accepts.'
              : 'The client funds escrow after you accept. Do not start work before then.',
      };
  }
}

/** Mirrors Booking.canBeCancelled() on the server. */
export const canCancel = (b: BookingLike) => b.paymentStatus !== 'paid' && ['pending', 'awaiting_payment', 'confirmed'].includes(b.status);

const DAY = 86_400_000;
const dateFmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function formatDate(s?: string): string {
  if (!s) return '';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : dateFmt(d);
}

/** Dates in words. `overdue` only applies while work is actually underway. */
export function bookingTiming(b: BookingLike, now = Date.now()): { text: string; overdue: boolean } {
  if (b.status === 'completed' && b.completedAt) return { text: `Completed ${formatDate(b.completedAt)}`, overdue: false };
  const start = b.startDate ? new Date(b.startDate) : null;
  const end = b.endDate ? new Date(b.endDate) : null;
  if (!end || Number.isNaN(end.getTime())) return { text: '', overdue: false };
  const range =
    start && !Number.isNaN(start.getTime()) && startOfDay(start) !== startOfDay(end)
      ? `${dateFmt(start)} – ${dateFmt(end)}`
      : dateFmt(end);
  if (['confirmed', 'in_progress'].includes(b.status)) {
    const days = Math.round((startOfDay(end) - startOfDay(new Date(now))) / DAY);
    if (days < 0) return { text: `Due ${dateFmt(end)} · ${-days} ${-days === 1 ? 'day' : 'days'} overdue`, overdue: true };
    if (days === 0) return { text: `Due today (${dateFmt(end)})`, overdue: false };
    return { text: `Due ${dateFmt(end)} · in ${days} ${days === 1 ? 'day' : 'days'}`, overdue: false };
  }
  return { text: `Requested for ${range}`, overdue: false };
}

/** Bookings needing this person's action first, then active, then finished; newest first within a group. */
export function sortBookings<T extends BookingLike>(list: T[], role: (b: T) => BookingRole): T[] {
  const rank = (b: T) => {
    const v = statusView(b, role(b));
    if (v.tone === 'action' && v.action !== 'leave-review') return 0;
    if (v.tone === 'waiting' || v.tone === 'alert') return 1;
    if (v.action === 'leave-review') return 2;
    return 3;
  };
  const t = (b: T) => new Date(b.createdAt || b.startDate || 0).getTime() || 0;
  return [...list].sort((a, b) => rank(a) - rank(b) || t(b) - t(a));
}

/** Link target for a card's primary action. Opening the booking is always safe; modals re-check role/status. */
export function actionHref(b: BookingLike, action?: NextAction): string {
  const base = `/bookings/${b._id}`;
  if (action === 'fund') return `${base}?action=fund`;
  if (action === 'submit') return `${base}?action=submit`;
  if (action === 'leave-review') return `${base}?action=review`;
  return base;
}

export const TRANSACTION_LABEL: Record<string, string> = {
  payment: 'Escrow payment',
  earning: 'Payment received',
  refund: 'Refund',
  escrow: 'Escrow',
  platform_fee: 'Platform fee',
  network_fee: 'Network fee',
};
