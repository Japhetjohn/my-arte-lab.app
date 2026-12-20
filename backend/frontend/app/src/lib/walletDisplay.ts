/**
 * Wallet presentation helpers. These only format and label values that the API returns:
 * no balance is calculated or adjusted here.
 */
import type { Transaction } from '@/types';

/** "1,234.50" (always two decimals). Amounts are USDC token amounts, never dollars. */
export function formatUsdcNumber(value: number | string | undefined | null): string {
  const n = Math.abs(Number(value) || 0);
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "1,234.50 USDC" */
export const formatUsdc = (value: number | string | undefined | null) => `${formatUsdcNumber(value)} USDC`;

/** Amount in a transaction's own currency: "150,000.00 NGN" or "20.00 USDC" (no currency symbols). */
export function formatAmountWithCurrency(value: number | string | undefined | null, currency?: string): string {
  const code = (currency || 'USDC').toUpperCase() === 'USD' ? 'USDC' : (currency || 'USDC').toUpperCase();
  return `${formatUsdcNumber(value)} ${code}`;
}

/** What this transaction took from the balance: the amount plus the network fee paid inside it. */
export function transactionTotal(tx: Transaction): number {
  const fee = Number(tx.networkFee) || 0;
  return Math.round(((Number(tx.amount) || 0) + fee) * 1e6) / 1e6;
}

/** Exact amount (up to 6 decimals, at least 2) so a total that includes a network fee is not rounded away. */
export function formatExactUsdcNumber(value: number): string {
  const n = Math.abs(Number(value) || 0);
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export type TxTone = 'success' | 'pending' | 'failed' | 'escrow' | 'neutral';
export type TxIcon = 'in' | 'out' | 'escrow' | 'refund';

export interface TransactionView {
  title: string;
  icon: TxIcon;
  statusLabel: string;
  tone: TxTone;
  /** '+' money in (confirmed), '−' money out, '' when nothing has moved (pending / failed). */
  sign: '+' | '−' | '';
  /** How the amount is drawn: credit (green), debit (dark), muted (not settled), void (failed, struck through). */
  amountStyle: 'credit' | 'debit' | 'muted' | 'void';
  amountText: string;
  reference?: string;
  bookingTitle?: string;
}

const PENDING = ['pending', 'processing', 'reserved'];
const FAILED = ['failed', 'cancelled', 'reversed', 'expired'];

function kindOf(tx: Transaction): 'deposit' | 'withdrawal' | 'escrow' | 'earning' | 'refund' | 'transfer_in' | 'transfer_out' | 'fee' | 'other' {
  const type = (tx.type || '').toLowerCase();
  if (type === 'deposit' || type === 'onramp') return 'deposit';
  if (type === 'withdrawal' || type === 'offramp') return 'withdrawal';
  if (type === 'payment' || type === 'escrow' || type === 'booking') return 'escrow';
  if (type === 'earning' || type === 'bonus') return 'earning';
  if (type === 'refund' || type === 'reversal') return 'refund';
  if (type === 'transfer_in') return 'transfer_in';
  if (type === 'transfer_out') return 'transfer_out';
  if (type === 'verification' || type === 'platform_fee' || type === 'network_fee' || type === 'adjustment') return 'fee';
  return 'other';
}

/** Direct Solana withdrawals are recorded by the backend when the transfer is submitted, not when it is confirmed on-chain. */
export const isDirectSolanaWithdrawal = (tx: Transaction) =>
  kindOf(tx) === 'withdrawal' && (tx.metadata?.provider === 'switch_wallet' || tx.paymentMethod === 'crypto');

export function describeTransaction(tx: Transaction): TransactionView {
  const status = (tx.status || '').toLowerCase();
  const isPending = PENDING.includes(status);
  const isFailed = FAILED.includes(status);
  const isDone = status === 'completed' || status === 'success';
  const kind = kindOf(tx);
  const booking = (tx as unknown as { booking?: { serviceTitle?: string } }).booking;
  const base = {
    amountText: Number(tx.networkFee) > 0
      ? `${formatExactUsdcNumber(transactionTotal(tx))} ${(tx.currency || 'USDC').toUpperCase()}`
      : formatAmountWithCurrency(tx.amount, tx.currency),
    reference: tx.reference || tx.transactionId || undefined,
    bookingTitle: booking && typeof booking === 'object' ? booking.serviceTitle : undefined,
  };
  const unsettled = (pendingLabel: string, failedLabel: string, title: string, icon: TxIcon): TransactionView | null => {
    if (isPending) return { ...base, title, icon, statusLabel: pendingLabel, tone: 'pending', sign: '', amountStyle: 'muted' };
    if (isFailed) return { ...base, title, icon, statusLabel: failedLabel, tone: 'failed', sign: '', amountStyle: 'void' };
    return null;
  };
  const otherStatus = !isDone && status ? status.charAt(0).toUpperCase() + status.slice(1) : '';

  switch (kind) {
    case 'deposit':
      return (
        unsettled(status === 'processing' ? 'Processing' : 'Awaiting payment', 'Not credited', 'Deposit', 'in') || {
          ...base, title: 'Deposit', icon: 'in', statusLabel: otherStatus || 'Credited', tone: 'success', sign: '+', amountStyle: 'credit',
        }
      );
    case 'withdrawal': {
      if (isDirectSolanaWithdrawal(tx)) {
        const solTitle = 'Withdrawal to Solana wallet';
        const pendingSol = unsettled('Awaiting confirmation', 'Not sent', solTitle, 'out');
        if (pendingSol) return pendingSol;
        // Newer withdrawals complete only after network confirmation; older records were marked
        // completed when submitted, so they keep the neutral "Submitted to network" label.
        const md = tx.metadata as Record<string, unknown> | undefined;
        if (md?.networkConfirmedAt) {
          return { ...base, title: solTitle, icon: 'out', statusLabel: 'Confirmed on network', tone: 'success', sign: '−', amountStyle: 'debit' };
        }
        return { ...base, title: solTitle, icon: 'out', statusLabel: 'Submitted to network', tone: 'neutral', sign: '−', amountStyle: 'debit' };
      }
      const pending = unsettled('Processing', 'Not sent', 'Withdrawal', 'out');
      if (pending) return pending;
      return { ...base, title: 'Withdrawal', icon: 'out', statusLabel: otherStatus || 'Paid out', tone: 'success', sign: '−', amountStyle: 'debit' };
    }
    case 'escrow':
      return (
        unsettled('Pending', 'Not paid', 'Escrow payment', 'escrow') || {
          ...base, title: 'Held in escrow', icon: 'escrow', statusLabel: 'Paid into escrow', tone: 'escrow', sign: '−', amountStyle: 'debit',
        }
      );
    case 'earning':
      return (
        unsettled('Pending', 'Not received', 'Payment received', 'in') || {
          ...base, title: 'Payment received', icon: 'in', statusLabel: 'Released from escrow', tone: 'success', sign: '+', amountStyle: 'credit',
        }
      );
    case 'refund':
      return (
        unsettled('Pending', 'Not refunded', 'Refund', 'refund') || {
          ...base, title: 'Refund', icon: 'refund', statusLabel: 'Returned to balance', tone: 'success', sign: '+', amountStyle: 'credit',
        }
      );
    case 'transfer_in':
      return unsettled('Pending', 'Not received', 'Transfer received', 'in') || {
        ...base, title: 'Transfer received', icon: 'in', statusLabel: 'Received', tone: 'success', sign: '+', amountStyle: 'credit',
      };
    case 'transfer_out':
      return unsettled('Pending', 'Not sent', 'Transfer sent', 'out') || {
        ...base, title: 'Transfer sent', icon: 'out', statusLabel: 'Sent', tone: 'neutral', sign: '−', amountStyle: 'debit',
      };
    case 'fee':
      return unsettled('Pending', 'Not charged', 'Fee', 'out') || {
        ...base, title: (tx.type || '').toLowerCase() === 'verification' ? 'Verification fee' : (tx.type || '').toLowerCase() === 'network_fee' ? 'Network fee' : (tx.type || '').toLowerCase() === 'adjustment' ? 'Balance correction' : 'Fee', icon: 'out', statusLabel: (tx.type || '').toLowerCase() === 'adjustment' ? 'Corrected' : 'Charged', tone: 'neutral', sign: '−', amountStyle: 'debit',
      };
    default:
      return unsettled('Pending', 'Failed', 'Transaction', 'out') || {
        ...base, title: 'Transaction', icon: 'out', statusLabel: otherStatus || 'Completed', tone: 'neutral', sign: '', amountStyle: 'debit',
      };
  }
}

/** Short reference for list rows: first 8 characters of the reference or transaction ID. */
export const shortReference = (ref?: string) => (ref ? (ref.length > 12 ? `${ref.slice(0, 8)}…` : ref) : '');

export interface TransactionGroup {
  key: string;
  label: string;
  items: Transaction[];
}

/** Groups transactions by calendar day: Today, Yesterday, then dates. Platform fees are internal and hidden. */
export function groupTransactionsByDay(transactions: Transaction[], now = new Date()): TransactionGroup[] {
  const groups = new Map<string, TransactionGroup>();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  for (const tx of transactions) {
    if ((tx.type as string) === 'platform_fee') continue;
    const d = tx.createdAt ? new Date(tx.createdAt) : null;
    let key = 'earlier';
    let label = 'Earlier';
    if (d && !isNaN(d.getTime())) {
      if (d.toDateString() === now.toDateString()) {
        key = 'today';
        label = 'Today';
      } else if (d.toDateString() === yesterday.toDateString()) {
        key = 'yesterday';
        label = 'Yesterday';
      } else {
        key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        label = d.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
        });
      }
    }
    if (!groups.has(key)) groups.set(key, { key, label, items: [] });
    groups.get(key)!.items.push(tx);
  }
  return [...groups.values()];
}
