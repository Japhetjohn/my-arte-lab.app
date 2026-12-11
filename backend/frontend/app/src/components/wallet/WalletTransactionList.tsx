import { ArrowDownLeft, ArrowUpRight, Lock, RotateCcw, ChevronRight, AlertCircle, Receipt } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import type { Transaction } from '@/types';
import { cn } from '@/lib/utils';
import { describeTransaction, groupTransactionsByDay, shortReference, type TxTone, type TxIcon } from '@/lib/walletDisplay';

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
  const groups = groupTransactionsByDay(transactions);

  return (
    <section aria-labelledby="wallet-tx-heading" className="pt-5">
      <div className="flex items-center justify-between gap-2 pb-2">
        <h2 id="wallet-tx-heading" className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">
          Recent transactions
        </h2>
        {isLoading && transactions.length > 0 && <Spinner size="sm" variant="primary" />}
      </div>

      {error && (
        <div role="alert" className="mb-2 p-3 rounded-[12px] bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 flex flex-wrap items-center justify-between gap-2 text-[14px] text-red-700 dark:text-red-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Transactions couldn't be loaded. {error}
          </span>
          {onRetry && (
            <button type="button" onClick={onRetry} className="min-h-[40px] px-3 rounded-[10px] bg-white dark:bg-gray-800 border border-red-200 dark:border-red-900/50 font-medium cursor-pointer">
              Try again
            </button>
          )}
        </div>
      )}

      {isLoading && transactions.length === 0 ? (
        <div className="py-10 flex items-center justify-center" aria-label="Loading transactions">
          <Spinner size="md" variant="primary" />
        </div>
      ) : groups.length === 0 ? (
        !error && (
          <div className="flex items-center gap-3 py-4 border-t border-[#DADDE1] dark:border-[#2f3032]" data-testid="tx-empty">
            <span className="w-10 h-10 rounded-full bg-gray-50 dark:bg-gray-800 text-gray-400 flex items-center justify-center shrink-0" aria-hidden="true">
              <Receipt className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[15px] font-medium text-gray-900 dark:text-gray-100">No transactions yet</p>
              <p className="text-[13px] text-gray-500 dark:text-gray-400">Deposits, withdrawals and booking payments will be listed here.</p>
            </div>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-3">
          {groups.map((group) => (
            <div key={group.key}>
              <h3 className="py-1.5 text-[12px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{group.label}</h3>
              <ul className="divide-y divide-[#DADDE1] dark:divide-[#2f3032] border-y border-[#DADDE1] dark:border-[#2f3032]">
                {group.items.map((tx, i) => {
                  const v = describeTransaction(tx);
                  const d = tx.createdAt ? new Date(tx.createdAt) : null;
                  const time = d && !isNaN(d.getTime()) ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
                  const ref = shortReference(v.reference);
                  const amount = `${v.sign}${v.amountText}`;
                  return (
                    <li key={tx.id || tx._id || tx.transactionId || `${group.key}-${i}`}>
                      <button
                        type="button"
                        onClick={() => onSelect?.(tx)}
                        data-testid="tx-row"
                        aria-label={`${v.title}, ${v.amountText}, ${v.statusLabel}${d ? `, ${d.toLocaleString()}` : ''}${v.reference ? `, reference ${v.reference}` : ''}. View details`}
                        className="w-full min-h-[64px] py-3 px-1 flex items-center gap-3 text-left hover:bg-gray-50 dark:hover:bg-white/[0.03] transition-colors cursor-pointer outline-none focus-visible:bg-gray-50 dark:focus-visible:bg-white/[0.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9747FF]/40 group"
                      >
                        <TxGlyph icon={v.icon} tone={v.tone} />
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-semibold text-gray-900 dark:text-gray-100 leading-snug break-words">{v.title}</span>
                          <span className="block text-[13px] text-gray-500 dark:text-gray-400 truncate">
                            {[time, v.bookingTitle, ref && `Ref ${ref}`].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="shrink-0 text-right max-w-[44%]">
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
                        <ChevronRight className="w-4 h-4 text-gray-300 dark:text-gray-600 group-hover:text-[#9747FF] shrink-0" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          {hasMore && onLoadMore && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={onLoadMore}
                disabled={isLoadingMore}
                className="min-h-[44px] px-5 rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] text-[15px] font-semibold text-gray-700 dark:text-gray-300 hover:border-[#9747FF] hover:text-[#9747FF] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isLoadingMore && <Spinner size="sm" variant="primary" />}
                {isLoadingMore ? 'Loading older transactions…' : 'Load older transactions'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
