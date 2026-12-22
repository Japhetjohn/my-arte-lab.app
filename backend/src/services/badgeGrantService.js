/**
 * Verified badges given from the dashboard: one-month (or longer) giveaways and permanent team badges.
 *
 * A grant is stored on its own (BadgeGrant) and only touches the user's badge when it starts:
 * - "Starting today" grants start straight away.
 * - Grants for a later month start at 00:00 UTC on the 1st of that month (the hourly verification check applies them).
 * If the user already has a paid badge, a giveaway adds its months after the paid period, so nothing they paid for is lost.
 * Cancelling puts back the badge the user had before, if it is still valid.
 */
const User = require('../models/User');
const BadgeGrant = require('../models/BadgeGrant');
const { isFounder, isUserVerified, PERMANENT_UNTIL } = require('../utils/verificationHelper');
const emailService = require('./emailService');
const emailTemplates = require('../utils/emailTemplates');
const notificationService = require('./notificationService');

const MAX_MONTHS = 12;

/** Add calendar months, keeping the time and clamping the day (Jan 31 + 1 = Feb 28/29). */
function addMonths(from, n) {
  const d = new Date(from);
  const day = d.getUTCDate();
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return out;
}

/** 'now' or 'YYYY-MM' -> the start date. A month in the past is refused. */
function startFrom(start, now = new Date()) {
  if (!start || start === 'now') return now;
  const m = /^(\d{4})-(\d{2})$/.exec(String(start));
  if (!m) throw httpError(400, 'Choose a month.');
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  if (date < thisMonth) throw httpError(400, 'That month has already passed.');
  // The current month means "from today".
  return date.getTime() === thisMonth.getTime() ? now : date;
}

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  e.status = status;
  return e;
}

const fmtDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

async function notify(user, title, message, email) {
  try {
    await notificationService.createNotification({ user: user._id, type: 'system', title, message, link: `/creator/${user._id}` });
  } catch { /* in-app notice is best effort */ }
  try {
    await emailService.sendCustomEmail({ to: user.email, ...email });
  } catch (err) {
    console.error('[Badges] email failed:', err.message);
  }
}

/** The badge is on now. */
function tellOn(user, grant) {
  const until = grant.permanent ? null : fmtDate(grant.endsAt);
  const months = grant.permanent ? null : grant.months;
  return notify(
    user,
    months ? "You've been gifted a verified badge" : 'You have a permanent verified badge',
    months ? `Your verified badge is on for ${months} month${months === 1 ? '' : 's'}, until ${until}.` : 'Your verified badge is on for good.',
    {
      subject: months ? "Congratulations, you've been gifted a verified badge" : 'You have a permanent verified badge',
      html: emailTemplates.badgeGranted({ firstName: user.firstName, months, until, profileUrl: `/creator/${user._id}` })
    }
  );
}

/** Given for a later month. */
function tellScheduled(user, grant) {
  const startsOn = fmtDate(grant.startsAt);
  return notify(
    user,
    "You've been gifted a verified badge",
    `Your verified badge starts on ${startsOn} for ${grant.months} month${grant.months === 1 ? '' : 's'}.`,
    {
      subject: "Congratulations, you've been gifted a verified badge",
      html: emailTemplates.badgeScheduled({ firstName: user.firstName, months: grant.months, startsOn, until: fmtDate(grant.endsAt) })
    }
  );
}

function tellCancelled(user, restoredUntil) {
  return notify(
    user,
    'Gifted badge cancelled',
    restoredUntil ? `Your gifted badge was cancelled. Your paid badge stays on until ${restoredUntil}.` : 'Your gifted verified badge was cancelled.',
    { subject: 'Your gifted badge was cancelled', html: emailTemplates.badgeCancelled({ firstName: user.firstName, restoredUntil }) }
  );
}

/** Put a grant on the user's badge (its start has come). */
async function apply(grant, now = new Date()) {
  const user = await User.findById(grant.user);
  if (!user) return null;
  const prev = user.verificationSubscription ? user.verificationSubscription.toObject?.() || { ...user.verificationSubscription } : {};
  const paidRunning = isUserVerified(user, now) && prev.source !== 'grant';
  let endsAt = grant.endsAt;
  if (grant.permanent) endsAt = PERMANENT_UNTIL;
  else if (paidRunning) endsAt = addMonths(prev.expiresAt, grant.months);

  grant.previous = {
    active: prev.active, source: prev.source, subscribedAt: prev.subscribedAt, expiresAt: prev.expiresAt,
    lastRenewalAt: prev.lastRenewalAt, autoRenew: prev.autoRenew
  };
  grant.endsAt = endsAt;
  grant.appliedAt = now;
  user.verificationSubscription = { active: true, source: 'grant', subscribedAt: now, expiresAt: endsAt, lastRenewalAt: now, autoRenew: false };
  user.isVerified = true;
  await user.save({ validateBeforeSave: false });
  await grant.save();
  await tellOn(user, grant);
  return grant;
}

async function grant({ email, start = 'now', months, permanent = false, note, by }) {
  const now = new Date();
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) throw httpError(400, 'Enter the user’s email.');
  const user = await User.findOne({ email: clean });
  if (!user) throw httpError(404, 'No MyArteLab account uses that email.');
  if (isFounder(user)) throw httpError(409, 'This account already has a permanent badge.');
  const running = await BadgeGrant.findOne({ user: user._id, cancelledAt: null, endsAt: { $gt: now } });
  if (running) throw httpError(409, 'This user already has a badge grant. Cancel it first to give a new one.');

  const isPermanent = permanent === true || permanent === 'true';
  const n = Number(months);
  if (!isPermanent && (!Number.isInteger(n) || n < 1 || n > MAX_MONTHS)) throw httpError(400, `Choose 1 to ${MAX_MONTHS} months.`);
  const startsAt = isPermanent ? now : startFrom(start, now);
  const record = await BadgeGrant.create({
    user: user._id,
    kind: isPermanent ? 'team' : 'giveaway',
    months: isPermanent ? undefined : n,
    permanent: isPermanent,
    startsAt,
    endsAt: isPermanent ? PERMANENT_UNTIL : addMonths(startsAt, n),
    note: String(note || '').trim().slice(0, 200) || undefined,
    grantedBy: by
  });
  if (startsAt <= now) await apply(record, now);
  else {
    await tellScheduled(user, record);
  }
  return record;
}

async function cancel(id, by) {
  const record = await BadgeGrant.findById(id);
  if (!record) throw httpError(404, 'Grant not found.');
  if (record.cancelledAt) return record;
  const now = new Date();
  if (record.endsAt <= now) throw httpError(409, 'This grant has already ended.');
  record.cancelledAt = now;
  record.cancelledBy = by;
  if (record.appliedAt) {
    const user = await User.findById(record.user);
    const p = record.previous || {};
    if (user && user.verificationSubscription?.source === 'grant') {
      const prevValid = p.source !== 'grant' && p.active !== false && p.expiresAt && new Date(p.expiresAt) > now;
      user.verificationSubscription = prevValid
        ? { active: true, source: p.source || 'paid', subscribedAt: p.subscribedAt, expiresAt: p.expiresAt, lastRenewalAt: p.lastRenewalAt, autoRenew: p.autoRenew }
        : { ...(user.verificationSubscription.toObject?.() || {}), active: false, autoRenew: false };
      user.isVerified = prevValid;
      await user.save({ validateBeforeSave: false });
    }
    if (user) await tellCancelled(user, user.verificationSubscription?.source !== 'grant' && user.isVerified ? fmtDate(user.verificationSubscription.expiresAt) : null);
  } else {
    const user = await User.findById(record.user);
    if (user) await tellCancelled(user, null);
  }
  await record.save();
  return record;
}

/** Hourly: start grants whose month has come. */
async function applyDue(now = new Date()) {
  const due = await BadgeGrant.find({ cancelledAt: null, appliedAt: null, startsAt: { $lte: now }, endsAt: { $gt: now } }).limit(500);
  for (const g of due) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await apply(g, now);
    } catch (err) {
      console.error(`[Badges] could not start grant ${g._id}:`, err.message);
    }
  }
  return due.length;
}

module.exports = { grant, cancel, applyDue, addMonths, startFrom };
