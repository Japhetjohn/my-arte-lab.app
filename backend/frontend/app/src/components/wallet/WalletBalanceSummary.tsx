import { ArrowDownLeft, ArrowUpRight, RefreshCw, ShieldCheck, ArrowRight, AlertCircle } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { formatUsdcNumber } from '@/lib/walletDisplay';

interface WalletBalanceSummaryProps {
  /** Spendable balance exactly as returned by GET /api/wallet (availableBalance). */
  availableBalance: number;
  /** Escrow total as returned by GET /api/wallet (escrowBalance). */
  escrowBalance: number;
  /** Part of escrowBalance held for disputed bookings. */
  disputedEscrowBalance?: number;
  /** Amount reserved for in-flight withdrawals (pendingWithdrawal). */
  pendingWithdrawal: number;
  /** Creator side: payments held for the creator's active bookings (incomingEarnings). */
  incomingEarnings: number;
  userRole: 'client' | 'creator';
  isWalletLoading?: boolean;
  isRefreshing?: boolean;
  walletError?: string | null;
  layout: 'desktop' | 'mobile';
  onAddFunds: () => void;
  onWithdraw: () => void;
  onRefresh?: () => void;
}

const ACTION_BUTTON =
  'flex-1 sm:flex-none h-[52px] px-5 rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] bg-white dark:bg-transparent hover:bg-gray-50 dark:hover:bg-white/[0.04] hover:border-[#9747FF] hover:text-[#9747FF] text-gray-800 dark:text-gray-200 font-semibold text-[16px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 focus-visible:ring-offset-2';

function BreakdownRow({ label, hint, value, testId }: { label: string; hint: string; value: number; testId: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3" data-testid={testId}>
      <div className="min-w-0">
        <dt className="text-[15px] font-medium text-gray-900 dark:text-gray-100">{label}</dt>
        <p className="text-[13px] text-gray-500 dark:text-gray-400 mt-0.5">{hint}</p>
      </div>
      <dd className="shrink-0 text-right text-[15px] font-semibold tabular-nums text-gray-900 dark:text-gray-100">
        {formatUsdcNumber(value)} <span className="text-[13px] font-medium text-gray-500 dark:text-gray-400">USDC</span>
      </dd>
    </div>
  );
}

export function WalletBalanceSummary({
  availableBalance,
  escrowBalance,
  disputedEscrowBalance = 0,
  pendingWithdrawal,
  incomingEarnings,
  userRole,
  isWalletLoading,
  isRefreshing,
  walletError,
  layout,
  onAddFunds,
  onWithdraw,
  onRefresh,
}: WalletBalanceSummaryProps) {
  // Floor to the cent for display, so the figure never shows more than can be spent (existing behaviour).
  const available = formatUsdcNumber(Math.floor((Number(availableBalance) || 0) * 100) / 100);
  const [whole, cents] = available.split('.');
  const isCreator = userRole === 'creator';
  const centered = layout === 'mobile';

  return (
    <section aria-labelledby="wallet-balance-heading" className="pb-5 border-b border-[#DADDE1] dark:border-[#2f3032]">
      <h1 className="sr-only">Wallet</h1>
      {walletError && (
        <div role="alert" className="mb-4 p-3 rounded-[12px] bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 flex flex-wrap items-center justify-between gap-2 text-[14px] text-red-700 dark:text-red-300">
          <span className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>We couldn't refresh your wallet. The figures below may be out of date. {walletError}</span>
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="min-h-[40px] px-3 rounded-[10px] bg-white dark:bg-gray-800 border border-red-200 dark:border-red-900/50 font-medium cursor-pointer disabled:opacity-60"
            >
              Try again
            </button>
          )}
        </div>
      )}

      <div className={cn('flex flex-col gap-5', !centered && 'sm:flex-row sm:items-end sm:justify-between')}>
        <div className={cn(centered && 'text-center')}>
          <div className={cn('flex items-center gap-1.5', centered && 'justify-center')}>
            <h2 id="wallet-balance-heading" className="text-[13px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              Available balance
            </h2>
            {isWalletLoading && <Spinner size="xs" variant="primary" />}
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                aria-label="Refresh wallet"
                className="w-[36px] h-[36px] -my-2 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
              >
                <RefreshCw className={cn('w-4 h-4', isRefreshing && 'animate-spin text-[#9747FF]')} />
              </button>
            )}
          </div>
          <p
            className={cn('mt-1 flex items-baseline gap-2 flex-wrap', centered && 'justify-center')}
            data-testid="available-balance"
            aria-label={`${available} USDC available`}
          >
            <span className="text-gray-950 dark:text-gray-50 tracking-tight tabular-nums">
              <span className="text-[44px] sm:text-[48px] font-bold leading-none">{whole}</span>
              <span className="text-[28px] sm:text-[30px] font-semibold">.{cents}</span>
            </span>
            <span className="text-[18px] font-semibold text-[#9747FF]">USDC</span>
          </p>
          <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400">
            USDC on Solana. Amounts are shown in USDC, not converted to dollars.
          </p>
        </div>

        <div className={cn('flex gap-2.5 w-full sm:w-auto', centered && 'max-w-sm mx-auto')}>
          <button type="button" onClick={onAddFunds} className={ACTION_BUTTON}>
            <ArrowDownLeft className="w-4 h-4" aria-hidden="true" />
            Add funds
          </button>
          <button type="button" onClick={onWithdraw} className={ACTION_BUTTON}>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            Withdraw
          </button>
        </div>
      </div>

      <dl className="mt-5 divide-y divide-[#DADDE1] dark:divide-[#2f3032] border-y border-[#DADDE1] dark:border-[#2f3032]">
        <BreakdownRow
          testId="protected-funds"
          label="Protected in escrow"
          hint={
            disputedEscrowBalance > 0
              ? `Paid for your active bookings. Not spendable until released or refunded. Includes ${formatUsdcNumber(disputedEscrowBalance)} USDC held while a dispute is reviewed.`
              : 'Paid for your active bookings. Not spendable until released or refunded.'
          }
          value={escrowBalance}
        />
        <BreakdownRow
          testId="reserved-funds"
          label="Reserved for withdrawal"
          hint="Set aside while a withdrawal is being processed."
          value={pendingWithdrawal}
        />
        {(isCreator || incomingEarnings > 0) && (
          <BreakdownRow
            testId="incoming-funds"
            label="Due to you on approval"
            hint="Clients' payments for your active bookings, held in escrow."
            value={incomingEarnings}
          />
        )}
      </dl>

      <div className="mt-4 flex items-start gap-3 rounded-[12px] bg-[#9747FF]/[0.05] dark:bg-[#9747FF]/10 p-3.5">
        <ShieldCheck className="w-5 h-5 text-[#9747FF] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 text-[14px] leading-relaxed text-gray-700 dark:text-gray-300">
          <p className="font-semibold text-gray-900 dark:text-gray-100">How escrow protects a booking</p>
          <p className="mt-0.5">
            {isCreator
              ? 'Clients pay into escrow before you start, so the money is set aside for you. It is released to your balance when the client approves your delivery.'
              : 'When you pay for a booking, the money leaves your available balance and is held in escrow. The creator is paid only after you approve the delivered work. If the booking is refunded, it returns to your available balance.'}
          </p>
          <a
            href="/bookings?view=active"
            className="mt-1.5 inline-flex items-center gap-1 min-h-[36px] font-semibold text-[#9747FF] hover:underline outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded"
          >
            View bookings with funds in escrow
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
