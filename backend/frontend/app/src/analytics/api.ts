import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';

/**
 * The analytics dashboard has its own sign-in (owner only), separate from user accounts.
 * The session token lives in this browser only and expires after 12 hours.
 */
const TOKEN_KEY = 'mal_analytics_session';

interface StoredSession { token: string; email: string; expiresAt: number }

export function readSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredSession;
    if (!s.token || Date.now() > s.expiresAt) {
      localStorage.removeItem(TOKEN_KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

export function saveSession(token: string, email: string, expiresIn: number) {
  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, email, expiresAt: Date.now() + expiresIn * 1000 - 60_000 }));
  } catch {
    // Storage blocked: the session lasts until the page is closed.
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing stored.
  }
}

export const dash = axios.create({ baseURL: '/api/analystics', timeout: 30000 });

dash.interceptors.request.use((config) => {
  const s = readSession();
  if (s) config.headers.Authorization = `Bearer ${s.token}`;
  return config;
});

dash.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err?.response?.status === 401 && !String(err.config?.url || '').includes('/login')) {
      clearSession();
      window.dispatchEvent(new CustomEvent('mal-analytics:signed-out'));
    }
    return Promise.reject(err);
  }
);

export const errorText = (err: unknown) => {
  const e = err as { response?: { data?: { error?: string; message?: string } }; message?: string };
  return e?.response?.data?.error || e?.response?.data?.message || (e?.message?.includes('timeout') ? 'The server took too long. Try again.' : 'Could not load. Check your connection and try again.');
};

/** Loads one dashboard endpoint; reloads when `key` changes. */
export function useDash<T>(path: string | null, params?: Record<string, unknown>) {
  const key = path ? `${path}?${JSON.stringify(params || {})}` : '';
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoading(true);
    setError('');
    dash.get(path, { params })
      .then((r) => { if (live) setData(r.data?.data as T); })
      .catch((e) => { if (live) setError(errorText(e)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, reload };
}
