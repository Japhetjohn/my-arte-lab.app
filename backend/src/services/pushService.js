/**
 * Web Push: tells people about new notifications and messages when the app is closed.
 * Needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (and optionally VAPID_SUBJECT) in the env.
 * Without them every call is a no-op. Sending never throws and never blocks the caller.
 */
const webpush = require('web-push');
const PushSubscription = require('../models/PushSubscription');

const MAX_DEVICES = 10;
let configured = null;

function isConfigured() {
  if (configured !== null) return configured;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configured = false);
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:support@myartelab.com', pub, priv);
    configured = true;
  } catch (err) {
    console.error('Push: bad VAPID keys:', err.message);
    configured = false;
  }
  return configured;
}

const publicKey = () => (isConfigured() ? process.env.VAPID_PUBLIC_KEY : null);

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// Only links inside the app.
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') ? u : '/notifications');

function validSubscription(sub) {
  return Boolean(
    sub && typeof sub.endpoint === 'string' && /^https:\/\//.test(sub.endpoint) && sub.endpoint.length <= 1000 &&
    sub.keys && typeof sub.keys.p256dh === 'string' && typeof sub.keys.auth === 'string' &&
    sub.keys.p256dh.length <= 200 && sub.keys.auth.length <= 100
  );
}

async function subscribe(userId, sub, userAgent) {
  if (!validSubscription(sub)) return null;
  const doc = await PushSubscription.findOneAndUpdate(
    { endpoint: sub.endpoint },
    { user: userId, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, userAgent: clip(userAgent, 300) },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  // Keep the newest few devices per person.
  const extra = await PushSubscription.find({ user: userId }).sort({ updatedAt: -1 }).skip(MAX_DEVICES).select('_id');
  if (extra.length) await PushSubscription.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
  return doc;
}

async function unsubscribe(userId, endpoint) {
  if (typeof endpoint !== 'string') return 0;
  const r = await PushSubscription.deleteOne({ user: userId, endpoint });
  return r.deletedCount || 0;
}

/**
 * Push to every device a person turned push on for.
 * payload: { title, body, url, tag }
 */
async function sendToUser(userId, payload) {
  if (!userId || !isConfigured()) return { sent: 0 };
  try {
    const subs = await PushSubscription.find({ user: userId }).lean();
    if (!subs.length) return { sent: 0 };
    const data = JSON.stringify({
      title: clip(payload.title || 'MyArteLab', 80),
      body: clip(payload.body, 160),
      url: safeUrl(payload.url),
      tag: payload.tag ? clip(payload.tag, 60) : undefined
    });
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, data, { TTL: 60 * 60 * 24, urgency: 'high' });
        sent++;
        PushSubscription.updateOne({ _id: s._id }, { lastSentAt: new Date() }).catch(() => {});
      } catch (err) {
        // 404/410: the browser dropped this subscription; forget it.
        if (err && (err.statusCode === 404 || err.statusCode === 410)) {
          await PushSubscription.deleteOne({ _id: s._id }).catch(() => {});
        } else {
          console.warn('Push failed:', err && (err.statusCode || err.message));
        }
      }
    }));
    return { sent };
  } catch (err) {
    console.warn('Push error:', err.message);
    return { sent: 0 };
  }
}

// Fire and forget.
function notify(userId, payload) {
  setImmediate(() => { sendToUser(userId, payload).catch(() => {}); });
}

module.exports = { isConfigured, publicKey, subscribe, unsubscribe, sendToUser, notify, _reset: () => { configured = null; } };
