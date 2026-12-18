import { useEffect, useState } from 'react';
import { CirclePlus, CircleArrowOutUpRight, ShieldCheck, Wallet, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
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

function CardStat({ label, value, hidden, testId, note }: { label: string; value: number; hidden: boolean; testId: string; note?: string }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <p className="text-[14px] text-white/75">{label}</p>
      <p className="mt-0.5 text-[20px] font-bold tabular-nums leading-tight">
        {hidden ? '••••' : money(value)} <span className="text-[13px] font-semibold text-white/75">USDC</span>
      </p>
      {note && !hidden && <p className="mt-0.5 text-[12px] text-white/75">{note}</p>}
    </div>
  );
}

function ActionButton({ icon: Icon, label, onClick, href }: { icon: typeof CirclePlus; label: string; onClick?: () => void; href?: string }) {
  const cls =
    'flex flex-col items-center justify-center gap-2 min-h-[84px] rounded-[14px] text-gray-900 dark:text-gray-100 hover:bg-[#9747FF]/[0.06] active:bg-[#9747FF]/10 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40';
  const inner = (
    <>
      <Icon className="w-7 h-7 text-[#9747FF]" strokeWidth={1.75} aria-hidden="true" />
      <span className="text-[16px] font-medium">{label}</span>
    </>
  );
  return href ? (
    <a href={href} className={cls}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}

export function WalletBalanceSummary({
  availableBalance,
  escrowBalance,
  disputedEscrowBalance = 0,
  pendingWithdrawal,
  incomingEarnings,
  userRole,
  firstName,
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
  const isCreator = userRole === 'creator';
  const showDue = isCreator || incomingEarnings > 0;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[24px] font-bold text-gray-950 dark:text-gray-50 leading-tight">
          {greeting()}
          {firstName ? `, ${firstName}` : ''}! <span aria-hidden="true">👋</span>
        </h1>
        <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400">Pay, get paid, withdraw.</p>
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
                    <span className="sr-only"> USDC</span>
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
            <p className="mt-2 text-[17px] text-white/75">USDC balance</p>
          </div>
          <span aria-hidden="true" className="w-16 h-16 shrink-0 rounded-[16px] bg-white/20 flex items-center justify-center">
            <Wallet className="w-7 h-7" strokeWidth={1.75} />
          </span>
        </div>

        <div className="my-5 border-t border-white/25" />

        <div className="grid grid-cols-2 gap-4">
          <CardStat
            testId="protected-funds"
            label="In escrow"
            value={escrowBalance}
            hidden={hidden}
            note={disputedEscrowBalance > 0 ? `${money(disputedEscrowBalance)} on hold for a dispute` : undefined}
          />
          {pendingWithdrawal > 0 ? (
            <CardStat testId="reserved-funds" label="Withdrawing" value={pendingWithdrawal} hidden={hidden} />
          ) : showDue ? (
            <CardStat testId="incoming-funds" label="Due to you" value={incomingEarnings} hidden={hidden} />
          ) : null}
        </div>
        {pendingWithdrawal > 0 && showDue && (
          <div className="mt-4">
            <CardStat testId="incoming-funds" label="Due to you" value={incomingEarnings} hidden={hidden} />
          </div>
        )}
      </section>

      {/* Actions */}
      <nav aria-label="Wallet actions" className="rounded-[20px] bg-white dark:bg-[#18191a] p-2 grid grid-cols-3 gap-1">
        <ActionButton icon={CirclePlus} label="Add" onClick={onAddFunds} />
        <ActionButton icon={CircleArrowOutUpRight} label="Withdraw" onClick={onWithdraw} />
        <ActionButton icon={ShieldCheck} label="Escrow" href="/bookings?view=active" />
      </nav>
    </div>
  );
}
