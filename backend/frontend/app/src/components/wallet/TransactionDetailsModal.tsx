import { useEffect, useState } from 'react';
import type React from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  X,
} from 'lucide-react';
import { FULL_PAGE_SHEET } from '@/components/booking/BookingScreen';
import { cn } from '@/lib/utils';
import { describeTransaction, formatExactUsdcNumber, formatUsdcNumber, isDirectSolanaWithdrawal, transactionTotal, type TxTone } from '@/lib/walletDisplay';
import { useIsMobile } from '@/hooks/use-mobile';
import { toast } from '@/components/ui/sonner';
import { walletService } from '@/lib/api';
import type { Transaction } from '@/types';

interface TransactionDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction: Transaction | null;
}

/** Two-ring status badge: green tick (done), amber clock (pending), red cross (failed), purple lock (escrow). */
const BADGE: Record<TxTone, { outer: string; inner: string; Icon: typeof Check }> = {
  success: { outer: 'bg-emerald-100 dark:bg-emerald-500/15', inner: 'bg-emerald-500', Icon: Check },
  pending: { outer: 'bg-amber-100 dark:bg-amber-500/15', inner: 'bg-amber-400', Icon: Clock },
  neutral: { outer: 'bg-amber-100 dark:bg-amber-500/15', inner: 'bg-amber-400', Icon: Clock },
  failed: { outer: 'bg-red-100 dark:bg-red-500/15', inner: 'bg-red-500', Icon: X },
  escrow: { outer: 'bg-[#9747FF]/15', inner: 'bg-[#9747FF]', Icon: Lock },
};

function StatusBadge({ tone }: { tone: TxTone }) {
  const { outer, inner, Icon } = BADGE[tone] ?? BADGE.neutral;
  return (
    <span aria-hidden="true" className={cn('w-[112px] h-[112px] rounded-full flex items-center justify-center', outer)}>
      <span className={cn('w-[76px] h-[76px] rounded-full flex items-center justify-center text-white', inner)}>
        <Icon className="w-9 h-9" strokeWidth={3} />
      </span>
    </span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 min-h-[48px] py-2">
      <span className="text-gray-500 dark:text-[#71767b] shrink-0">{label}</span>
      <span className="min-w-0 text-right text-gray-900 dark:text-[#e7e9ea] font-medium">{children}</span>
    </div>
  );
}

export function TransactionDetailsModal({
  isOpen,
  onClose,
  transaction,
}: TransactionDetailsModalProps) {
  const isMobile = useIsMobile();
  const [enrichedTx, setEnrichedTx] = useState<Transaction | null>(transaction);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Synchronize with selected transaction and fetch authoritative backend details
  useEffect(() => {
    if (!isOpen || !transaction) {
      setEnrichedTx(null);
      return;
    }

    setEnrichedTx(transaction);

    const txId = transaction.transactionId || transaction.id || transaction._id;
    if (!txId) return;

    let isMounted = true;
    walletService.getTransactionDetails(txId)
      .then((res) => {
        if (isMounted && res.data?.data) {
          setEnrichedTx(res.data.data);
        }
      })
      .catch(() => {
        // Retain initial transaction data if endpoint fails
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, transaction]);

  if (!isOpen || !transaction) {
    return null;
  }

  const currentTx = enrichedTx || transaction;

  // Format currency and amount
  const rawAmount = Number(currentTx.amount) || 0;
  // Network fee paid inside this same transaction (the total that left the balance is amount + fee).
  const networkFee = Number(currentTx.networkFee) || 0;
  const currency = (currentTx.currency || 'USDC').toUpperCase();
  const isDeposit = currentTx.type === 'deposit' || currentTx.type === 'transfer_in' || currentTx.type === 'earning';
  const isWithdrawal = currentTx.type === 'withdrawal' || currentTx.type === 'transfer_out' || currentTx.type === 'payment';

  // Same labels and signs as the transaction list. Amounts are token/currency amounts, never "$".
  const view = describeTransaction(currentTx);
  void isDeposit;
  void isWithdrawal;

  // Status message
  const statusStr = (currentTx.status || '').toLowerCase();
  const isCompleted = statusStr === 'completed' || statusStr === 'success';
  const isFailed = statusStr === 'failed' || statusStr === 'cancelled' || statusStr === 'reversed';

  // One short line, only where it helps. The status label already says the rest.
  const getResultMessage = (): string | null => {
    if (currentTx.type === 'adjustment') return 'Removes an amount that was shown in your balance but never reached your wallet.';
    if (isCompleted && isDirectSolanaWithdrawal(currentTx)) return 'Sent on Solana.';
    if (isCompleted && (currentTx.type === 'payment' || currentTx.type === 'escrow')) {
      return 'Released when the work is approved. Refunded if cancelled.';
    }
    if (!isCompleted && !isFailed && currentTx.type === 'deposit') return 'Credited once the payment is confirmed.';
    if (isFailed && currentTx.type === 'deposit') return currentTx.errorMessage || null;
    if (isFailed) return currentTx.errorMessage || 'Not completed. Any held amount was returned.';
    return null;
  };

  // Copy to clipboard helper matching AddFundsModal pattern
  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(label);
    toast.success(`${label} copied to clipboard`);
    setTimeout(() => {
      setCopiedField(null);
    }, 2000);
  };

  // Date formatting
  const dateObj = currentTx.createdAt || currentTx.completedAt ? new Date(currentTx.completedAt || currentTx.createdAt) : null;
  const formattedDate = dateObj && !isNaN(dateObj.getTime())
    ? dateObj.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
    : null;

  // On-chain Solana explorer link
  const rawSig = currentTx.transactionHash || currentTx.metadata?.signature || (currentTx.blockchainNetwork === 'SOLANA' && currentTx.reference?.length && currentTx.reference.length > 40 ? currentTx.reference : null);
  const solanaSignature = (rawSig && /^[1-9A-HJ-NP-Za-km-z]{64,128}$/.test(rawSig)) ? rawSig : null;

  const message = getResultMessage();
  const reference = currentTx.reference || currentTx.transactionId || '';

  // Same sheet layout as Add funds / Withdraw: title row, big amount, a few rows. No borders, no dividers.
  const content = (
    <div className="flex flex-col h-full max-h-[100dvh] sm:max-h-[85vh] overflow-hidden text-gray-900 dark:text-[#e7e9ea]">
      <div className="shrink-0 flex items-center justify-between pb-1 bg-white dark:bg-black">
        <div className="flex items-center gap-2">
          {isMobile && (
            <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center text-gray-800 dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer">
              <ArrowLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
            </button>
          )}
          <h2 className="text-[20px] font-semibold text-gray-900 dark:text-[#e7e9ea]">{view.title}</h2>
        </div>
        {!isMobile && (
        <button
          type="button"
          onClick={onClose}
          className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-[#16181c] transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pt-3 pb-2 space-y-4">
        {/* Status first, like a result screen: big badge, bold status, plain amount (no + / −). */}
        <div className="flex flex-col items-center text-center pt-2 pb-4">
          <StatusBadge tone={view.tone} />
          <p data-testid="tx-detail-status" className="mt-5 text-[24px] leading-8 font-bold text-[#111827] dark:text-[#e7e9ea]">
            {view.statusLabel}
          </p>
          <p className="mt-1 text-[17px] font-medium text-gray-600 dark:text-[#e7e9ea] tabular-nums">
            {networkFee > 0 ? formatExactUsdcNumber(transactionTotal(currentTx)) : formatUsdcNumber(rawAmount)} {currency}
          </p>
          {message && <p className="mt-2 px-6 text-[14px] text-gray-500 dark:text-[#71767b]">{message}</p>}
        </div>

        <div className="px-1 text-[15px]">
          {networkFee > 0 && (
            <>
              <Row label="Amount"><span className="tabular-nums">{formatExactUsdcNumber(rawAmount)} {currency}</span></Row>
              <Row label="Network fee"><span data-testid="tx-detail-network-fee" className="tabular-nums">{formatExactUsdcNumber(networkFee)} {currency}</span></Row>
              <Row label="Total"><span className="tabular-nums">{formatExactUsdcNumber(transactionTotal(currentTx))} {currency}</span></Row>
            </>
          )}
          {formattedDate && <Row label="Date">{formattedDate}</Row>}
          {currentTx.beneficiary?.bankName && (
            <Row label="Bank">
              {currentTx.beneficiary.bankName}
              {currentTx.beneficiary.accountNumberMasked ? ` ${currentTx.beneficiary.accountNumberMasked}` : ''}
            </Row>
          )}
          {currentTx.beneficiary?.accountName && <Row label="Name"><span className="block truncate">{currentTx.beneficiary.accountName}</span></Row>}
          {currentTx.destinationAmount !== undefined && currentTx.destinationAmount > 0 && (
            <Row label="Paid out">
              {Number(currentTx.destinationAmount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currentTx.destinationCurrency || 'NGN'}
            </Row>
          )}
          {currentTx.counterparty && (currentTx.counterparty.name || currentTx.counterparty.email) && (
            <Row label={currentTx.type === 'transfer_out' ? 'To' : 'From'}>
              <span className="block truncate">{currentTx.counterparty.name || currentTx.counterparty.email}</span>
            </Row>
          )}
          {currentTx.fee !== undefined && Number(currentTx.fee) > 0 && <Row label="Fee">{formatUsdcNumber(Number(currentTx.fee))} USDC</Row>}
          {reference && (
            <Row label="Reference">
              <span className="inline-flex items-center gap-1 max-w-full">
                <span className="font-mono text-[13px] truncate" title={reference}>{reference}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(reference, 'Reference')}
                  className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10 cursor-pointer dark:text-[#71767b]"
                  aria-label={copiedField === 'Reference' ? 'Reference copied' : 'Copy reference'}
                >
                  {copiedField === 'Reference' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </span>
            </Row>
          )}
          {solanaSignature && (
            <div className="pt-2">
              <a
                href={`https://solscan.io/tx/${solanaSignature}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[44px] text-[15px] font-medium text-[#9747FF] hover:underline"
              >
                View on Solscan <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      </div>
      <div className="shrink-0 pb-[max(env(safe-area-inset-bottom,0px),16px)]" />
    </div>
  );

  // Responsive presentation: Mobile Bottom Sheet (Drawer) vs Desktop Modal (Dialog)
  // Exactly matching AddFundsModal's responsive implementation
  if (isMobile) {
    return (
      <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent showCloseButton={false} onFocusOutside={(e) => e.preventDefault()} className={FULL_PAGE_SHEET}>
          <DialogTitle className="sr-only">Transaction details</DialogTitle>
          <DialogDescription className="sr-only">
            View transaction details and receipt
          </DialogDescription>
          {content}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="bg-white dark:bg-black text-gray-900 dark:text-[#e7e9ea] rounded-[24px] max-h-[85vh] sm:max-w-[440px] flex flex-col p-6 pb-0 border-0 shadow-xl focus:outline-none z-[150]"
      >
        <DialogTitle className="sr-only">Transaction details</DialogTitle>
        <DialogDescription className="sr-only">
          View transaction details and receipt
        </DialogDescription>
        {content}
      </DialogContent>
    </Dialog>
  );
}
