import { useEffect, useState } from 'react';
import type React from 'react';
import { CirclePlus, History, Wallet, Eye, EyeOff, AlertCircle } from 'lucide-react';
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
  /** Creator side: what clients have paid into escrow for this creator's bookings (paid out on approval). */
  incomingEarnings?: number;
  firstName?: string;
  isWalletLoading?: boolean;
  isRefreshing?: boolean;
  walletError?: string | null;
  onAddFunds: () => void;
  onWithdraw: () => void;
  /** Shows the full activity list. */
  onHistory?: () => void;
  onRefresh?: () => void;
}

const HIDE_KEY = 'myartelab_hide_balance';

/** Floors to the cent, so the figure never shows more than can be spent. */
function money(n: number) {
  return formatUsdcNumber(Math.floor((Number(n) || 0) * 100) / 100);
}

/** Circular arrows around a dollar sign, as in the reference wallet's Withdraw action. */
function WithdrawIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 16H3v5" />
      <path d="M12 7.5v9" />
      <path d="M14.2 9.3h-2.9a1.35 1.35 0 0 0 0 2.7h1.4a1.35 1.35 0 0 1 0 2.7H9.8" />
    </svg>
  );
}

function ActionButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col lg:flex-row items-center justify-center gap-3 min-h-[96px] lg:min-h-[72px] rounded-[12px] text-[#111827] dark:text-[#e7e9ea] hover:bg-[#9747FF]/[0.06] active:bg-[#9747FF]/10 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
    >
      <span className="w-8 h-8 flex items-center justify-center text-[#9747FF]">{icon}</span>
      <span className="text-[14px] leading-[150%] lg:text-[16px]">{label}</span>
    </button>
  );
}

export function WalletBalanceSummary({
  availableBalance,
  escrowBalance,
  disputedEscrowBalance = 0,
  incomingEarnings = 0,
  firstName,
  isWalletLoading,
  isRefreshing,
  walletError,
  onAddFunds,
  onWithdraw,
  onHistory,
  onRefresh,
}: WalletBalanceSummaryProps) {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(HIDE_KEY, hidden ? '1' : '0');
    } catch {
      /* storage unavailable: keep in memory */
    }
  }, [hidden]);

  const available = money(availableBalance);
  const [whole, cents] = available.split('.');

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <header>
        <h1 className="text-[18px] leading-[135%] font-semibold text-[#181d27] dark:text-[#e7e9ea] lg:text-[30px] lg:leading-[38px] lg:font-normal">
          Hello{firstName ? `, ${firstName}` : ''} <span aria-hidden="true">👋</span>
        </h1>
        <p className="mt-1 text-[12px] leading-[150%] text-[#4b5563] dark:text-[#71767b] lg:text-[16px]">Pay. Get paid. Withdraw.</p>
      </header>

      {walletError && (
        <div role="alert" className="p-3 rounded-[14px] bg-red-50 dark:bg-red-950/40 flex items-center justify-between gap-3 text-[14px] text-red-700 dark:text-red-300">
          <span className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            Couldn't refresh your wallet.
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="shrink-0 min-h-[40px] px-3 rounded-[10px] bg-white dark:bg-[#16181c] font-semibold cursor-pointer disabled:opacity-60"
            >
              Try again
            </button>
          )}
        </div>
      )}

      {/* Balance card */}
      <section aria-labelledby="wallet-balance-heading" className="rounded-[16px] bg-[#9747FF] text-white p-6">
        <div className="flex items-start justify-between gap-2 pb-6 lg:gap-4 lg:pb-8">
          <div className="min-w-0">
            <h2 id="wallet-balance-heading" className="flex items-center gap-2 mb-1 text-[16px] leading-6 font-medium text-white/90 lg:mb-2.5 lg:text-[18px]">
              Wallet balance
              {(isWalletLoading || isRefreshing) && <Spinner size="xs" variant="white" />}
            </h2>
            <div className="flex items-center gap-2">
              <p
                className="tabular-nums tracking-tight leading-none"
                data-testid="available-balance"
                aria-label={hidden ? 'Balance hidden' : `${available} USDC available`}
              >
                {hidden ? (
                  <span className="text-[36px] leading-10 font-bold lg:text-[42.75px] lg:leading-[48px]">••••</span>
                ) : (
                  <>
                    <span className="text-[36px] leading-10 font-bold lg:text-[42.75px] lg:leading-[48px]">{whole}</span>
                    <span className="text-[24px] font-bold lg:text-[28px]">.{cents}</span>
                    <span className="ml-1.5 text-[16px] font-medium text-white/85 lg:text-[18px]">USDC</span>
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setHidden((v) => !v)}
                aria-label={hidden ? 'Show balance' : 'Hide balance'}
                aria-pressed={hidden}
                data-testid="toggle-balance"
                className="w-11 h-11 -my-2 flex items-center justify-center rounded-full text-white/85 hover:bg-white/15 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                {hidden ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
              </button>
            </div>
          </div>
          <span aria-hidden="true" className="min-w-14 min-h-14 w-14 h-14 shrink-0 rounded-[16px] bg-white/20 flex items-center justify-center">
            <Wallet className="w-6 h-6" strokeWidth={1.75} />
          </span>
        </div>

        {/* Escrow, both sides: what is waiting for you as a creator, and what you paid that is held until you approve. */}
        <div data-testid="protected-funds" className={cn('pt-6 lg:pt-8 grid gap-4', incomingEarnings > 0 && escrowBalance > 0 && 'grid-cols-2')}>
          {(incomingEarnings > 0 || escrowBalance <= 0) && (
            <div data-testid="escrow-incoming">
              <p className="text-[14px] text-white/80 lg:text-[16px] lg:mb-2.5">In escrow</p>
              <p className="mt-1 text-[20px] leading-7 font-bold tabular-nums lg:text-[24px]">
                {hidden ? '••••' : money(incomingEarnings)} <span className="text-[14px] font-semibold text-white/80">USDC</span>
              </p>
              {incomingEarnings > 0 && !hidden && <p className="mt-1 text-[13px] text-white/80">Yours when the client approves</p>}
            </div>
          )}
          {escrowBalance > 0 && (
            <div data-testid="escrow-paid">
              <p className="text-[14px] text-white/80 lg:text-[16px] lg:mb-2.5">Paid into escrow</p>
              <p className="mt-1 text-[20px] leading-7 font-bold tabular-nums lg:text-[24px]">
                {hidden ? '••••' : money(escrowBalance)} <span className="text-[14px] font-semibold text-white/80">USDC</span>
              </p>
              {!hidden && (
                <p className="mt-1 text-[13px] text-white/80">
                  {disputedEscrowBalance > 0 ? `${money(disputedEscrowBalance)} on hold for a dispute` : 'Released when you approve'}
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      <nav aria-label="Wallet actions" className="rounded-[16px] bg-white dark:bg-black p-2 grid grid-cols-3 gap-1">
        <ActionButton icon={<CirclePlus className="w-8 h-8" strokeWidth={1.75} aria-hidden="true" />} label="Add" onClick={onAddFunds} />
        <ActionButton icon={<WithdrawIcon className="w-8 h-8" />} label="Withdraw" onClick={onWithdraw} />
        {onHistory && <ActionButton icon={<History className="w-8 h-8" strokeWidth={1.75} aria-hidden="true" />} label="History" onClick={onHistory} />}
      </nav>
    </div>
  );
}
