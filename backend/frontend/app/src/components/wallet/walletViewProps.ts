import type { Transaction } from '@/types';

/** Props shared by the desktop and mobile wallet layouts. Balances are passed through from GET /api/wallet. */
export interface WalletViewProps {
  user?: unknown;
  /** First name for the greeting. */
  firstName?: string;
  balance: number;
  availableBalance: number;
  pendingWithdrawal?: number;
  escrowBalance?: number;
  disputedEscrowBalance?: number;
  incomingEarnings?: number;
  solanaAddress?: string | null;
  userCountry?: { countryCode: string; countryName: string; defaultCurrency: string } | null;
  userRole?: 'client' | 'creator';
  transactions: Transaction[];
  isLoading?: boolean;
  isWalletLoading?: boolean;
  isTransactionsLoading?: boolean;
  isLoadingMore?: boolean;
  hasMoreTransactions?: boolean;
  walletError?: string | null;
  transactionsError?: string | null;
  onAddFunds: () => void;
  onWithdraw: () => void;
  onRefresh?: () => void;
  onLoadMore?: () => void;
  onSelectTransaction?: (tx: Transaction) => void;
}
