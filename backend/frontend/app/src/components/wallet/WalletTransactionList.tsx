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
  /** Controlled "show all" (set by the History action). */
  showAll?: boolean;
  onShowAllChange?: (v: boolean) => void;
}

const TONE_TEXT: Record<TxTone, string> = {
  success: 'text-emerald-700 dark:text-emerald-400',
  pending: 'text-amber-700 dark:text-amber-400',
  failed: 'text-red-600 dark:text-red-400',
  escrow: 'text-[#7a2fe0] dark:text-[#b17cff]',
  neutral: 'text-gray-600 dark:text-[#71767b]',
};

function TxGlyph({ icon, tone }: { icon: TxIcon; tone: TxTone }) {
  const Icon = icon === 'escrow' ? Lock : icon === 'refund' ? RotateCcw : icon === 'in' ? ArrowDownLeft : ArrowUpRight;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'w-11 h-11 rounded-full flex items-center justify-center shrink-0',
        icon === 'escrow'
          ? 'bg-[#9747FF]/10 text-[#9747FF]'
          : tone === 'success' && icon !== 'out'
            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40'
            : 'bg-gray-100 text-gray-600 dark:bg-[#16181c] dark:text-[#e7e9ea]'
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
  showAll: showAllProp,
  onShowAllChange,
}: WalletTransactionListProps) {
  const [showAllState, setShowAllState] = useState(false);
  const showAll = showAllProp ?? showAllState;
  const setShowAll = (v: boolean) => (onShowAllChange ? onShowAllChange(v) : setShowAllState(v));
  const visible = showAll ? transactions : transactions.slice(0, PREVIEW_COUNT);
  const canExpand = !showAll && (transactions.length > PREVIEW_COUNT || Boolean(hasMore));

  return (
    <section aria-labelledby="wallet-tx-heading" id="wallet-activity" className="scroll-mt-4">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 id="wallet-tx-heading" className="text-[20px] leading-[130%] font-semibold text-[#111827] dark:text-[#e7e9ea]">
          Recent activity
        </h2>
        {isLoading && transactions.length > 0 && <Spinner size="sm" variant="primary" />}
      </div>

      {error && (
        <div role="alert" className="mb-3 p-3 rounded-[14px] bg-red-50 dark:bg-red-950/40 flex items-center justify-between gap-3 text-[14px] text-red-700 dark:text-red-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Couldn't load activity.
          </span>
          {onRetry && (
            <button type="button" onClick={onRetry} className="shrink-0 min-h-[40px] px-3 rounded-[10px] bg-white dark:bg-[#16181c] font-semibold cursor-pointer">
              Try again
            </button>
          )}
        </div>
      )}

      <div>
        {isLoading && transactions.length === 0 ? (
          <div className="py-12 flex items-center justify-center" aria-label="Loading activity">
            <Spinner size="md" variant="primary" />
          </div>
        ) : transactions.length === 0 ? (
          !error && (
            <div className="py-8 px-6 text-center" data-testid="tx-empty">
              <p className="text-[14px] text-[#4b5563] dark:text-[#e7e9ea]">No recent activity</p>
              <p className="mt-1 text-[12px] text-gray-400 dark:text-[#71767b]">Your transaction history will appear here</p>
            </div>
          )
        ) : (
          <ul className="flex flex-col gap-1 -mx-2">
            {visible.map((tx, i) => {
              const v = describeTransaction(tx);
              const key = String(tx.id || tx._id || tx.transactionId || `tx-${i}`);
              const d = tx.createdAt ? new Date(tx.createdAt) : null;
              const valid = d && !isNaN(d.getTime());
              const when = valid ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onSelect?.(tx)}
                    data-testid="tx-row"
                    aria-haspopup="dialog"
                    aria-label={`${v.title}, ${v.amountText}, ${v.statusLabel}${valid ? `, ${d.toLocaleString()}` : ''}. View details`}
                    className="w-full min-h-[64px] py-2.5 px-2 flex items-center gap-3 text-left rounded-[14px] hover:bg-white dark:hover:bg-white/[0.04] active:bg-white transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 dark:active:bg-black"
                  >
                    <TxGlyph icon={v.icon} tone={v.tone} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea] leading-snug break-words">{v.title}</span>
                      <span className="block mt-0.5 text-[13px] text-gray-500 dark:text-[#71767b] truncate">{when}</span>
                    </span>
                    <span className="shrink-0 text-right max-w-[50%]">
                      <span
                        data-testid="tx-amount"
                        className={cn(
                          'block text-[15px] font-semibold tabular-nums whitespace-nowrap',
                          v.amountStyle === 'credit' && 'text-emerald-700 dark:text-emerald-400',
                          v.amountStyle === 'debit' && 'text-[#111827] dark:text-[#e7e9ea]',
                          v.amountStyle === 'muted' && 'text-gray-500 dark:text-[#71767b]',
                          v.amountStyle === 'void' && 'text-gray-400 dark:text-[#71767b] line-through'
                        )}
                      >
                        {v.sign}{v.amountText}
                      </span>
                      <span data-testid="tx-status" className={cn('block mt-0.5 text-[12px] font-medium', TONE_TEXT[v.tone])}>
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

      {/* Page ending: one full-width button under the list, so the page closes cleanly. */}
      {(canExpand || (showAll && hasMore && onLoadMore) || (showAll && transactions.length > PREVIEW_COUNT)) && (
        <div className="pt-5">
          <button
            type="button"
            data-testid="activity-more"
            onClick={() => {
              if (canExpand) setShowAll(true);
              else if (showAll && hasMore && onLoadMore) onLoadMore();
              else setShowAll(false);
            }}
            disabled={isLoadingMore}
            className="w-full h-[48px] rounded-[12px] bg-white dark:bg-black border border-[#e5e7eb] dark:border-[#2f3336] shadow-[0_1px_2px_0_rgba(0,0,0,0.05)] text-[16px] text-[#111827] dark:text-[#e7e9ea] hover:bg-gray-50 dark:hover:bg-white/[0.04] inline-flex items-center justify-center gap-2 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-60"
          >
            {isLoadingMore && <Spinner size="sm" variant="primary" />}
            {canExpand ? 'View all' : showAll && hasMore && onLoadMore ? (isLoadingMore ? 'Loading…' : 'Load more') : 'Show less'}
          </button>
        </div>
      )}
    </section>
  );
}
