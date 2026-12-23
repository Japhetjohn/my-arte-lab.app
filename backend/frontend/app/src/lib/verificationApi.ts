import { api } from '@/contexts/AuthContext';

export interface VerificationStatus {
  isVerified: boolean;
  subscription: {
    active: boolean;
    subscribedAt?: string;
    expiresAt?: string;
    gracePeriodEndsAt?: string;
    inGracePeriod: boolean;
    autoRenew: boolean;
  };
  price: number;
  currency: string;
}

export const verificationService = {
  getStatus: async (): Promise<VerificationStatus> => {
    const response = await api.get('/verification/status');
    return response.data.data;
  },

  subscribe: async (plan: 'monthly' | 'half_year' | 'yearly' = 'monthly'): Promise<{ message: string; expiresAt: string; plan: string; balance: number }> => {
    const response = await api.post('/verification/subscribe', { plan });
    return response.data.data;
  },

  /** Off keeps the badge until its end date. */
  setAutoRenew: async (on: boolean): Promise<{ message: string; autoRenew: boolean; expiresAt: string }> => {
    const response = await api.post('/verification/auto-renew', { on });
    return response.data.data;
  },

  /** The plan the next renewal uses. Nothing is charged now. */
  setPlan: async (plan: 'monthly' | 'half_year' | 'yearly'): Promise<{ message: string; plan: string; expiresAt: string }> => {
    const response = await api.post('/verification/plan', { plan });
    return response.data.data;
  },

  cancel: async (): Promise<{ message: string }> => {
    const response = await api.delete('/verification/cancel');
    return response.data.data;
  },
};
