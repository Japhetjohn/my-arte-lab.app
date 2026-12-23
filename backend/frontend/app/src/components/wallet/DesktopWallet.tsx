import { useState } from 'react';
import { AppSidebar } from '@/components/layout/Rail';
import { WalletBalanceSummary } from './WalletBalanceSummary';
import { WalletTransactionList } from './WalletTransactionList';
import type { WalletViewProps } from './walletViewProps';

export function DesktopWallet({
  availableBalance,
  firstName,
  escrowBalance = 0,
  disputedEscrowBalance = 0,
  incomingEarnings = 0,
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
  const [showAll, setShowAll] = useState(false);
  const showHistory = () => {
    setShowAll(true);
    requestAnimationFrame(() => document.getElementById('wallet-activity')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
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

        <section aria-label="Wallet" className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto pb-16 flex flex-col gap-8">
          <WalletBalanceSummary
            availableBalance={availableBalance}
            firstName={firstName}
            escrowBalance={escrowBalance}
            disputedEscrowBalance={disputedEscrowBalance}
            incomingEarnings={incomingEarnings}
            isWalletLoading={isWalletLoading}
            isRefreshing={isRefreshing}
            walletError={walletError}
            onAddFunds={onAddFunds}
            onWithdraw={onWithdraw}
            onHistory={showHistory}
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
            showAll={showAll}
            onShowAllChange={setShowAll}
          />
        </section>

        {/* Right column left empty on purpose: keeps the 3-column grid, nothing to read. */}
        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>
    </div>
  );
}
