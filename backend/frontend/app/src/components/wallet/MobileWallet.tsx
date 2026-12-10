import { useState } from 'react';
import { WalletBalanceSummary } from './WalletBalanceSummary';
import { WalletTransactionList } from './WalletTransactionList';
import type { WalletViewProps } from './walletViewProps';

export function MobileWallet({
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
    <section aria-label="Wallet" className="bg-white dark:bg-[#18191a] max-w-xl mx-auto px-4 pt-4 pb-28 text-gray-900 dark:text-gray-100">
      <WalletBalanceSummary
        layout="mobile"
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
  );
}
