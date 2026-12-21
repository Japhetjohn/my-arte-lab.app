
// Types for wallet
export interface WalletAsset {
  id: string;
  currency: string;
  balance: number;
  usdEquivalent: number;
  icon?: string;
}

export interface Transaction {
  id: string;
  type: 'deposit' | 'withdrawal' | 'payment' | 'earning' | 'refund';
  status: 'pending' | 'completed' | 'failed' | 'cancelled';
  amount: number;
  currency: string;
  usdEquivalent?: number;
  description: string;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface Bank {
  id: string;
  name: string;
  code: string;
  logo?: string;
}

export interface Beneficiary {
  id: string;
  name: string;
  bankId: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  createdAt: string;
}

