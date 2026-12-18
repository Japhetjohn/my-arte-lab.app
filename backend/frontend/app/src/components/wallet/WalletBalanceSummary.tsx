import { useEffect, useState } from 'react';
import type React from 'react';
import { CirclePlus, Wallet, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { MinimalMobileHeader } from '@/components/layout/MinimalMobileHeader';
import { Spinner } from '@/components/ui/spinner';
import { formatUsdcNumber } from '@/lib/walletDisplay';

interface WalletBalanceSummaryProps {
  /** Spendable balance exactly as returned by GET /api/wallet (availableBalance). */
  availableBalance: number;
  /** Escrow total as returned by GET /api/wallet (escrowBalance). */
  escrowBalance: number;
  /** Part of escrowBalance held for disputed bookings. */
  disputedEscrowBalance?: number;
  /** Mobile only: draw the minimal header (menu, wordmark, avatar) above the greeting. */
  showMobileHeader?: boolean;
  firstName?: string;
  isWalletLoading?: boolean;
  isRefreshing?: boolean;
  walletError?: string | null;
  onAddFunds: () => void;
  onWithdraw: () => void;
  onRefresh?: () => void;
}

const HIDE_KEY = 'myartelab_hide_balance';

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Floors to the cent, so the figure never shows more than can be spent. */
function money(n: number) {
  return formatUsdcNumber(Math.floor((Number(n) || 0) * 100) / 100);
}

/** Circular arrows around a dollar sign, as in the reference wallet's Withdraw action. */
function WithdrawIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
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
      className="flex flex-col items-center justify-center gap-[10px] min-h-[96px] rounded-[16px] text-gray-900 dark:text-gray-100 hover:bg-[#9747FF]/[0.06] active:bg-[#9747FF]/10 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
    >
      <span className="text-[#9747FF]">{icon}</span>
      <span className="text-[16px]">{label}</span>
    </button>
  );
}

export function WalletBalanceSummary({
  availableBalance,
  escrowBalance,
  disputedEscrowBalance = 0,
  firstName,
  showMobileHeader,
  isWalletLoading,
  isRefreshing,
  walletError,
  onAddFunds,
  onWithdraw,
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
    <div className="flex flex-col gap-6">
      {showMobileHeader && <MinimalMobileHeader />}

      <header>
        <h1 className="text-[24px] font-bold text-gray-950 dark:text-gray-50 leading-tight">
          {greeting()}
          {firstName ? `, ${firstName}` : ''}! <span aria-hidden="true">👋</span>
        </h1>
        <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400">Pay. Get paid. Withdraw.</p>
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
              className="shrink-0 min-h-[40px] px-3 rounded-[10px] bg-white dark:bg-gray-800 font-semibold cursor-pointer disabled:opacity-60"
            >
              Try again
            </button>
          )}
        </div>
      )}

      {/* Balance card */}
      <section aria-labelledby="wallet-balance-heading" className="rounded-[20px] bg-[#9747FF] text-white p-6 shadow-[0_8px_24px_-12px_rgba(151,71,255,0.6)]">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="wallet-balance-heading" className="flex items-center gap-2 text-[17px] font-medium text-white/90">
              Wallet balance
              {(isWalletLoading || isRefreshing) && <Spinner size="xs" variant="white" />}
            </h2>
            <div className="mt-2 flex items-center gap-2">
              <p
                className="tabular-nums tracking-tight leading-none"
                data-testid="available-balance"
                aria-label={hidden ? 'Balance hidden' : `${available} USDC available`}
              >
                {hidden ? (
                  <span className="text-[44px] font-bold">••••</span>
                ) : (
                  <>
                    <span className="text-[44px] font-bold">{whole}</span>
                    <span className="text-[28px] font-bold">.{cents}</span>
                    <span className="ml-2 text-[20px] font-semibold text-white/85">USDC</span>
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
          <span aria-hidden="true" className="w-16 h-16 shrink-0 rounded-[16px] bg-white/20 flex items-center justify-center">
            <Wallet className="w-7 h-7" strokeWidth={1.75} />
          </span>
        </div>

        <div className="my-5 border-t border-white/25" />

        <div data-testid="protected-funds">
          <p className="text-[15px] text-white/80">In escrow</p>
          <p className="mt-1 text-[22px] font-bold tabular-nums leading-tight">
            {hidden ? '••••' : money(escrowBalance)} <span className="text-[14px] font-semibold text-white/80">USDC</span>
          </p>
          {disputedEscrowBalance > 0 && !hidden && (
            <p className="mt-1 text-[13px] text-white/80">{money(disputedEscrowBalance)} on hold for a dispute</p>
          )}
        </div>
      </section>

      <nav aria-label="Wallet actions" className="rounded-[20px] bg-white dark:bg-[#18191a] p-2 grid grid-cols-2 gap-1">
        <ActionButton icon={<CirclePlus className="w-[30px] h-[30px]" strokeWidth={1.9} aria-hidden="true" />} label="Add" onClick={onAddFunds} />
        <ActionButton icon={<WithdrawIcon className="w-[30px] h-[30px]" />} label="Withdraw" onClick={onWithdraw} />
      </nav>
    </div>
  );
}
