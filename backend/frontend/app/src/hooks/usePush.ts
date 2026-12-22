import { useCallback, useEffect, useState } from 'react';
import { api } from '@/contexts/AuthContext';
import { getPushState, turnOffPush, turnOnPush, type PushState } from '@/lib/push';

export function usePush() {
  const [state, setState] = useState<PushState>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    getPushState(api)
      .then((s) => live && setState(s))
      .catch(() => live && setState('unsupported'));
    return () => {
      live = false;
    };
  }, []);

  const set = useCallback(async (on: boolean) => {
    setBusy(true);
    setError('');
    try {
      setState(on ? await turnOnPush(api) : await turnOffPush(api));
    } catch {
      setError("Couldn't turn on notifications. Try again.");
      setState(await getPushState(api).catch(() => 'off' as PushState));
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, busy, error, turnOn: () => set(true), turnOff: () => set(false) };
}
