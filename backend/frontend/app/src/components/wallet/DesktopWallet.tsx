import { useState } from 'react';
import { AppSidebar, RailSection, RailList } from '@/components/layout/Rail';
import { WalletBalanceSummary } from './WalletBalanceSummary';
import { WalletTransactionList } from './WalletTransactionList';
import type { WalletViewProps } from './walletViewProps';

export function DesktopWallet({
  availableBalance,
  pendingWithdrawal = 0,
  escrowBalance = 0,
  disputedEscrowBalance = 0,
  incomingEarnings = 0,
  userRole = 'client',
  transactions = [],
  isWalletLoading = false,
  isTransactionsLoading = false,
  isLoadingMore = false,
  hasMoreTransactions = false,
  walletError,
  transactionsError,
  onAddFunds,
  onWithdraw,
  onRefresh,
  onLoadMore,
  onSelectTransaction,
}: WalletViewProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const handleRefresh = async () => {
    if (!onRefresh || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <section aria-label="Wallet" className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto flex flex-col">
          <WalletBalanceSummary
            layout="desktop"
            availableBalance={availableBalance}
            escrowBalance={escrowBalance}
            disputedEscrowBalance={disputedEscrowBalance}
            pendingWithdrawal={pendingWithdrawal}
            incomingEarnings={incomingEarnings}
            userRole={userRole}
            isWalletLoading={isWalletLoading}
            isRefreshing={isRefreshing}
            walletError={walletError}
            onAddFunds={onAddFunds}
            onWithdraw={onWithdraw}
            onRefresh={onRefresh ? handleRefresh : undefined}
          />
          <WalletTransactionList
            transactions={transactions}
            isLoading={isTransactionsLoading}
            isLoadingMore={isLoadingMore}
            hasMore={hasMoreTransactions}
            error={transactionsError}
            onRetry={onRefresh ? handleRefresh : undefined}
            onLoadMore={onLoadMore}
            onSelect={onSelectTransaction}
          />
        </section>

        <aside className="hidden lg:flex flex-col gap-6 lg:col-span-3 sticky top-20">
          <RailSection title="About your wallet">
            <RailList
              items={[
                'Balances are held in USDC on the Solana network.',
                'Add funds by local bank transfer or mobile money where available, or by sending USDC on Solana.',
                'Withdraw to a bank account where available, or to a Solana wallet.',
              ]}
            />
          </RailSection>
        </aside>
      </div>
    </div>
  );
}
