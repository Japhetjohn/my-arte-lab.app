import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Lock, RotateCcw, AlertCircle } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import type { Transaction } from '@/types';
import { cn } from '@/lib/utils';
import { describeTransaction, type TxTone, type TxIcon } from '@/lib/walletDisplay';

interface WalletTransactionListProps {
  transactions: Transaction[];
  isLoading?: boolean;
  isLoadingMore?: boolean;
  hasMore?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onLoadMore?: () => void;
  onSelect?: (tx: Transaction) => void;
}

const TONE_TEXT: Record<TxTone, string> = {
  success: 'text-emerald-700 dark:text-emerald-400',
  pending: 'text-amber-700 dark:text-amber-400',
  failed: 'text-red-600 dark:text-red-400',
  escrow: 'text-[#7a2fe0] dark:text-[#b17cff]',
  neutral: 'text-gray-600 dark:text-gray-400',
};

const TONE_DOT: Record<TxTone, string> = {
  success: 'bg-emerald-500',
  pending: 'bg-amber-500',
  failed: 'bg-red-500',
  escrow: 'bg-[#9747FF]',
  neutral: 'bg-gray-400',
};

function TxGlyph({ icon, tone }: { icon: TxIcon; tone: TxTone }) {
  const Icon = icon === 'escrow' ? Lock : icon === 'refund' ? RotateCcw : icon === 'in' ? ArrowDownLeft : ArrowUpRight;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'w-10 h-10 rounded-full flex items-center justify-center shrink-0 border',
        icon === 'escrow'
          ? 'bg-purple-50 border-purple-100 text-[#9747FF] dark:bg-[#9747FF]/15 dark:border-transparent'
          : tone === 'success' && icon !== 'out'
            ? 'bg-emerald-50 border-emerald-100 text-emerald-600 dark:bg-emerald-950/40 dark:border-transparent'
            : 'bg-gray-50 border-gray-200 text-gray-500 dark:bg-gray-800 dark:border-transparent'
      )}
    >
      <Icon className="w-4 h-4" />
    </span>
  );
}

const PREVIEW_COUNT = 5;

export function WalletTransactionList({
  transactions,
  isLoading,
  isLoadingMore,
  hasMore,
  error,
  onRetry,
  onLoadMore,
  onSelect,
}: WalletTransactionListProps) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? transactions : transactions.slice(0, PREVIEW_COUNT);
  const canExpand = !showAll && (transactions.length > PREVIEW_COUNT || Boolean(hasMore));

  return (
    <section aria-labelledby="wallet-tx-heading">
      <div className="flex items-center justify-between gap-2 pb-3">
        <h2 id="wallet-tx-heading" className="text-[22px] font-bold text-gray-950 dark:text-gray-50">
          Recent activity
        </h2>
        {isLoading && transactions.length > 0 ? (
          <Spinner size="sm" variant="primary" />
        ) : canExpand ? (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="min-h-[44px] px-1 text-[17px] font-medium text-[#9747FF] hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded"
          >
            View all
          </button>
        ) : showAll && transactions.length > PREVIEW_COUNT ? (
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="min-h-[44px] px-1 text-[17px] font-medium text-[#9747FF] hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded"
          >
            Show less
          </button>
        ) : null}
      </div>

      {error && (
        <div role="alert" className="mb-3 p-3 rounded-[14px] bg-red-50 dark:bg-red-950/40 flex items-center justify-between gap-3 text-[14px] text-red-700 dark:text-red-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Couldn't load activity.
          </span>
          {onRetry && (
            <button type="button" onClick={onRetry} className="shrink-0 min-h-[40px] px-3 rounded-[10px] bg-white dark:bg-gray-800 font-semibold cursor-pointer">
              Try again
            </button>
          )}
        </div>
      )}

      <div className="rounded-[20px] bg-white dark:bg-[#18191a] overflow-hidden">
        {isLoading && transactions.length === 0 ? (
          <div className="py-12 flex items-center justify-center" aria-label="Loading activity">
            <Spinner size="md" variant="primary" />
          </div>
        ) : transactions.length === 0 ? (
          !error && (
            <div className="py-10 px-6 text-center" data-testid="tx-empty">
              <p className="text-[17px] text-gray-700 dark:text-gray-300">No recent activity</p>
              <p className="mt-3 text-[15px] text-gray-400 dark:text-gray-500">Your transaction history will appear here</p>
            </div>
          )
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-[#2f3032]">
            {visible.map((tx, i) => {
              const v = describeTransaction(tx);
              const d = tx.createdAt ? new Date(tx.createdAt) : null;
              const when =
                d && !isNaN(d.getTime())
                  ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
                  : '';
              const amount = `${v.sign}${v.amountText}`;
              return (
                <li key={tx.id || tx._id || tx.transactionId || `tx-${i}`}>
                  <button
                    type="button"
                    onClick={() => onSelect?.(tx)}
                    data-testid="tx-row"
                    aria-label={`${v.title}, ${v.amountText}, ${v.statusLabel}${d ? `, ${d.toLocaleString()}` : ''}${v.reference ? `, reference ${v.reference}` : ''}. View details`}
                    className="w-full min-h-[68px] py-3 px-4 flex items-center gap-3 text-left hover:bg-gray-50 dark:hover:bg-white/[0.03] transition-colors cursor-pointer outline-none focus-visible:bg-gray-50 dark:focus-visible:bg-white/[0.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9747FF]/40"
                  >
                    <TxGlyph icon={v.icon} tone={v.tone} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-semibold text-gray-900 dark:text-gray-100 leading-snug break-words">{v.title}</span>
                      <span className="block text-[13px] text-gray-500 dark:text-gray-400 truncate">{when}</span>
                    </span>
                    <span className="shrink-0 text-right max-w-[46%]">
                      <span
                        data-testid="tx-amount"
                        className={cn(
                          'block text-[15px] font-semibold tabular-nums whitespace-nowrap',
                          v.amountStyle === 'credit' && 'text-emerald-700 dark:text-emerald-400',
                          v.amountStyle === 'debit' && 'text-gray-900 dark:text-gray-100',
                          v.amountStyle === 'muted' && 'text-gray-500 dark:text-gray-400',
                          v.amountStyle === 'void' && 'text-gray-400 dark:text-gray-500 line-through'
                        )}
                      >
                        {amount}
                      </span>
                      <span data-testid="tx-status" className={cn('mt-0.5 inline-flex items-center gap-1.5 text-[12px] font-medium', TONE_TEXT[v.tone])}>
                        <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', TONE_DOT[v.tone])} aria-hidden="true" />
                        {v.statusLabel}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {showAll && hasMore && onLoadMore && (
        <div className="text-center pt-4">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={isLoadingMore}
            className="min-h-[48px] px-5 rounded-[12px] bg-white dark:bg-[#18191a] text-[15px] font-semibold text-[#9747FF] hover:bg-[#9747FF]/[0.06] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {isLoadingMore && <Spinner size="sm" variant="primary" />}
            {isLoadingMore ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </section>
  );
}
