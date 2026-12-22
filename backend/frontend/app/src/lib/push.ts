/**
 * Push notifications on this device (Web Push through the app's service worker).
 * The server only pushes to devices that turned it on here.
 */
import type { AxiosInstance } from 'axios';

export type PushState =
  | 'loading'
  | 'unsupported' // browser can't, or push isn't set up on the server
  | 'install' // iPhone/iPad: only works from the Home Screen app
  | 'blocked' // the person blocked notifications in the browser
  | 'off'
  | 'on';

const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const browserCan = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

let keyCache: Promise<string | null> | null = null;
function serverKey(api: AxiosInstance): Promise<string | null> {
  if (!keyCache) {
    keyCache = api
      .get('/push/key')
      .then((r) => (r.data?.data?.publicKey as string) || null)
      .catch(() => {
        keyCache = null;
        return null;
      });
  }
  return keyCache;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!browserCan()) return null;
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return existing;
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export async function getPushState(api: AxiosInstance): Promise<PushState> {
  if (!browserCan()) return isIOS() && !isStandalone() ? 'install' : 'unsupported';
  if (isIOS() && !isStandalone()) return 'install';
  if (!(await serverKey(api))) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  const reg = await registration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return 'off';
  // Keep the server in step (new sign-in on this device, rotated endpoint).
  api.post('/push/subscribe', { subscription: sub.toJSON() }).catch(() => {});
  return 'on';
}

/** Must run from a tap (browsers only ask for permission after a user gesture). */
export async function turnOnPush(api: AxiosInstance): Promise<PushState> {
  const key = await serverKey(api);
  if (!key) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return 'blocked';
  if (permission !== 'granted') return 'off';
  const reg = await registration();
  if (!reg) return 'unsupported';
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  }
  await api.post('/push/subscribe', { subscription: sub.toJSON() });
  return 'on';
}

export async function turnOffPush(api: AxiosInstance): Promise<PushState> {
  const reg = await registration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) {
    await api.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => false);
  }
  return 'off';
}

/**
 * On sign-out: stop pushing that account's notifications to this device. The browser keeps its push
 * permission and subscription, so signing back in turns push back on without asking again.
 */
export function forgetPushOnSignOut(api: AxiosInstance, authHeader: unknown) {
  if (!browserCan() || !authHeader) return;
  navigator.serviceWorker
    .getRegistration('/')
    .then((reg) => (reg ? reg.pushManager.getSubscription() : null))
    .then((sub) => {
      if (!sub) return;
      api.post('/push/unsubscribe', { endpoint: sub.endpoint }, { headers: { Authorization: String(authHeader) } }).catch(() => {});
    })
    .catch(() => {});
}

/** After sign-in: if push is already on in this browser, link it to the signed-in account (no prompt). */
export function relinkPush(api: AxiosInstance) {
  if (!browserCan() || Notification.permission !== 'granted') return;
  navigator.serviceWorker
    .getRegistration('/')
    .then((reg) => (reg ? reg.pushManager.getSubscription() : null))
    .then((sub) => {
      if (sub) api.post('/push/subscribe', { subscription: sub.toJSON() }).catch(() => {});
    })
    .catch(() => {});
}
