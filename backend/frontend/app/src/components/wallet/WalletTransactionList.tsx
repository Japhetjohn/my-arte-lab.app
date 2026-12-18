import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Lock, RotateCcw, AlertCircle, ChevronDown, Copy, Check, ExternalLink } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import type { Transaction } from '@/types';
import { cn } from '@/lib/utils';
import { describeTransaction, formatUsdcNumber, type TxTone, type TxIcon } from '@/lib/walletDisplay';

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
  showAll: showAllProp,
  onShowAllChange,
}: WalletTransactionListProps) {
  const [showAllState, setShowAllState] = useState(false);
  const showAll = showAllProp ?? showAllState;
  const setShowAll = (v: boolean) => (onShowAllChange ? onShowAllChange(v) : setShowAllState(v));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    }).catch(() => {});
  };
  const visible = showAll ? transactions : transactions.slice(0, PREVIEW_COUNT);
  const canExpand = !showAll && (transactions.length > PREVIEW_COUNT || Boolean(hasMore));

  return (
    <section aria-labelledby="wallet-tx-heading" id="wallet-activity" className="scroll-mt-4">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 id="wallet-tx-heading" className="text-[20px] leading-[130%] font-semibold text-[#111827] dark:text-gray-50">
          Recent activity
        </h2>
        {isLoading && transactions.length > 0 ? (
          <Spinner size="sm" variant="primary" />
        ) : canExpand ? (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="min-h-[44px] px-1 text-[16px] leading-[145%] font-medium text-[#9747FF] hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded"
          >
            View all
          </button>
        ) : showAll && transactions.length > PREVIEW_COUNT ? (
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="min-h-[44px] px-1 text-[16px] leading-[145%] font-medium text-[#9747FF] hover:underline cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded"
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

      <div className="rounded-[16px] bg-white dark:bg-[#18191a] overflow-hidden">
        {isLoading && transactions.length === 0 ? (
          <div className="py-12 flex items-center justify-center" aria-label="Loading activity">
            <Spinner size="md" variant="primary" />
          </div>
        ) : transactions.length === 0 ? (
          !error && (
            <div className="py-8 px-6 text-center" data-testid="tx-empty">
              <p className="text-[14px] text-[#4b5563] dark:text-gray-300">No recent activity</p>
              <p className="mt-1 text-[12px] text-gray-400 dark:text-gray-500">Your transaction history will appear here</p>
            </div>
          )
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-[#2f3032]">
            {visible.map((tx, i) => {
              const v = describeTransaction(tx);
              const key = String(tx.id || tx._id || tx.transactionId || `tx-${i}`);
              const open = openKey === key;
              const d = tx.createdAt ? new Date(tx.createdAt) : null;
              const valid = d && !isNaN(d.getTime());
              const when = valid ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
              const fullWhen = valid ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
              const amount = `${v.sign}${v.amountText}`;
              const fee = Number(tx.fee) || 0;
              const rawSig = tx.transactionHash || tx.metadata?.signature;
              const signature = rawSig && /^[1-9A-HJ-NP-Za-km-z]{64,128}$/.test(rawSig) ? rawSig : null;
              const panelId = `tx-details-${i}`;
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => setOpenKey(open ? null : key)}
                    data-testid="tx-row"
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={`${v.title}, ${v.amountText}, ${v.statusLabel}${valid ? `, ${d.toLocaleString()}` : ''}`}
                    className="w-full min-h-[68px] py-3 px-4 flex items-center gap-3 text-left hover:bg-gray-50 dark:hover:bg-white/[0.03] transition-colors cursor-pointer outline-none focus-visible:bg-gray-50 dark:focus-visible:bg-white/[0.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9747FF]/40"
                  >
                    <TxGlyph icon={v.icon} tone={v.tone} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-medium text-[#111827] dark:text-gray-100 leading-snug break-words">{v.title}</span>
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
                    <ChevronDown aria-hidden="true" className={cn('w-4 h-4 shrink-0 text-gray-400 transition-transform', open && 'rotate-180')} />
                  </button>
                  {open && (
                    <dl id={panelId} data-testid="tx-details" className="mx-4 mb-3 px-4 py-1 rounded-[14px] bg-gray-50 dark:bg-white/[0.04] text-[14px] divide-y divide-gray-200/70 dark:divide-[#2f3032]">
                      <div className="flex justify-between gap-3 py-2.5">
                        <dt className="text-gray-500 dark:text-gray-400">Status</dt>
                        <dd className={cn('font-medium text-right', TONE_TEXT[v.tone])}>{v.statusLabel}</dd>
                      </div>
                      <div className="flex justify-between gap-3 py-2.5">
                        <dt className="text-gray-500 dark:text-gray-400">Amount</dt>
                        <dd className="font-medium text-right tabular-nums text-gray-900 dark:text-gray-100">{v.amountText}</dd>
                      </div>
                      {fee > 0 && (
                        <div className="flex justify-between gap-3 py-2.5">
                          <dt className="text-gray-500 dark:text-gray-400">Fee</dt>
                          <dd className="font-medium text-right tabular-nums text-gray-900 dark:text-gray-100">{formatUsdcNumber(fee)} USDC</dd>
                        </div>
                      )}
                      {fullWhen && (
                        <div className="flex justify-between gap-3 py-2.5">
                          <dt className="text-gray-500 dark:text-gray-400">Date</dt>
                          <dd className="text-right text-gray-900 dark:text-gray-100">{fullWhen}</dd>
                        </div>
                      )}
                      {v.reference && (
                        <div className="flex items-center justify-between gap-3 py-1.5">
                          <dt className="text-gray-500 dark:text-gray-400 shrink-0">Reference</dt>
                          <dd className="min-w-0 flex items-center gap-1">
                            <span className="truncate font-mono text-[13px] text-gray-900 dark:text-gray-100">{v.reference}</span>
                            <button
                              type="button"
                              onClick={() => copy(key, v.reference!)}
                              aria-label={copied === key ? 'Reference copied' : 'Copy reference'}
                              className="w-[36px] h-[36px] shrink-0 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-200/70 dark:hover:bg-white/10 cursor-pointer"
                            >
                              {copied === key ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                            </button>
                          </dd>
                        </div>
                      )}
                      {signature && (
                        <div className="py-2.5">
                          <a href={`https://solscan.io/tx/${signature}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-[#9747FF] hover:underline">
                            View on Solscan <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        </div>
                      )}
                    </dl>
                  )}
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
