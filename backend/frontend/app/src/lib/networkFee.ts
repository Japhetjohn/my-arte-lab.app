import { useEffect, useState } from 'react';
import { api } from '@/contexts/AuthContext';

/**
 * The network fee the signed-in user pays for an action. It is quoted live by the server from the payment
 * provider (never a fixed number), so it is fetched each time a payment screen opens.
 */
export type NetworkFeeFor =
  | { for: 'booking'; id: string }
  | { for: 'project'; id: string }
  | { for: 'verification' }
  | { for: 'withdrawal'; amount: number };

export interface NetworkFeeQuote {
  amount: number;
  networkFee: number;
  total: number;
  currency: string;
}

export async function getNetworkFee(params: NetworkFeeFor): Promise<NetworkFeeQuote> {
  const res = await api.get('/wallet/network-fee', { params, timeout: 20000 });
  return res.data?.data as NetworkFeeQuote;
}

/** Fetches the fee while `params` is set; `error` holds the server's reason when it can't be quoted. */
export function useNetworkFee(params: NetworkFeeFor | null) {
  const key = params ? JSON.stringify(params) : '';
  const [quote, setQuote] = useState<NetworkFeeQuote | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!key) {
      setQuote(null);
      setError('');
      return;
    }
    let live = true;
    setLoading(true);
    setError('');
    const t = setTimeout(() => {
      getNetworkFee(JSON.parse(key))
        .then((q) => live && setQuote(q))
        .catch((err) => {
          if (!live) return;
          setQuote(null);
          const data = (err as { response?: { data?: { error?: string; message?: string } } }).response?.data;
          setError(data?.error || data?.message || "Couldn't get the network fee. Try again.");
        })
        .finally(() => live && setLoading(false));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key, nonce]);

  return { quote, loading, error, retry: () => setNonce((n) => n + 1) };
}

/** Network fees are fractions of a cent to a few cents: show them exactly, without trailing zeros. */
export const formatFee = (n: number) => `${Number(n.toFixed(6)).toString()} USDC`;
