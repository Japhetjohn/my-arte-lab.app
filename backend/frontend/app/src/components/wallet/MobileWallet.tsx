import { useState } from 'react';
import { WalletBalanceSummary } from './WalletBalanceSummary';
import { WalletTransactionList } from './WalletTransactionList';
import type { WalletViewProps } from './walletViewProps';

export function MobileWallet({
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
    <section aria-label="Wallet" className="max-w-xl mx-auto px-1 pt-2 pb-10 flex flex-col gap-8 text-gray-900 dark:text-[#e7e9ea]">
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
  );
}
