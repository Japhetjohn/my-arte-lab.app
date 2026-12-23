/**
 * Verification Authority Helper
 * Single authoritative source of truth for verification status and founder lifetime access across MyArteLab.
 */

// Stable internal user IDs for the two platform founders:
// 1. Japhet John (japhetjohnk@gmail.com)
// 2. Ebuka Esiobu (ebuka.esiobu@myartelab.com)
const FOUNDER_IDS = new Set([
  '6983ea1691b5040eb0fb0276',
  '6984f82a2398198b0598ba50'
]);

// Verified emails for the two platform founders
const FOUNDER_EMAILS = new Set([
  'japhetjohnk@gmail.com',
  'ebuka.esiobu@myartelab.com'
]);

/**
 * Determine if a user object corresponds to one of the two platform founders.
 * Identification is based strictly on stable internal IDs or verified founder emails.
 * Display names NEVER grant founder status.
 *
 * @param {object} user - User document or lean object
 * @returns {boolean}
 */
function isFounder(user) {
  if (!user) return false;
  const idStr = (user._id || user.id || '').toString();
  if (idStr && FOUNDER_IDS.has(idStr)) return true;
  const emailStr = (user.email || '').trim().toLowerCase();
  if (emailStr && FOUNDER_EMAILS.has(emailStr)) return true;
  return false;
}

// A permanent badge (team members) is stored as a subscription that ends on this date.
const PERMANENT_UNTIL = new Date('9999-12-31T00:00:00.000Z');
const isPermanentExpiry = (d) => !!d && new Date(d).getUTCFullYear() >= 9000;

/**
 * Advance a date by exactly 1 calendar month with day-of-month clamping.
 * e.g., Jan 15 -> Feb 15
 *       Jan 31 -> Feb 28 (or Feb 29 in leap year)
 *       Oct 24 -> Nov 24
 *
 * @param {Date|string|number} startDate
 * @returns {Date}
 */
function addOneCalendarMonth(startDate) {
  const date = new Date(startDate);
  const originalHours = date.getUTCHours();
  const originalMinutes = date.getUTCMinutes();
  const originalSeconds = date.getUTCSeconds();
  const originalMs = date.getUTCMilliseconds();

  const targetMonth = date.getUTCMonth() + 1;
  date.setUTCMonth(targetMonth);

  // If the day overflowed to the next month (e.g. Jan 31 -> Mar 3), clamp to last day of target month
  if (date.getUTCMonth() !== (targetMonth % 12)) {
    date.setUTCDate(0); // Sets to last day of previous month
  }

  date.setUTCHours(originalHours, originalMinutes, originalSeconds, originalMs);
  return date;
}

/**
 * Authoritative rule for determining whether a user is currently verified.
 * 
 * Rules:
 * 1. Platform founders (Japhet and Ebuka) have permanent lifetime verification.
 * 2. Ordinary users:
 *    - Must have an active verificationSubscription record (`active !== false`).
 *    - Must have a valid `expiresAt` timestamp.
 *    - Current time must be strictly before `expiresAt`.
 *    - An expired subscription or unconfirmed/cancelled payment does NOT grant verification.
 *    - A stale `isVerified: true` database flag alone is NOT sufficient.
 *
 * @param {object} user - User document or lean object
 * @param {Date} [now] - Current timestamp (default: new Date())
 * @returns {boolean}
 */
function isUserVerified(user, now = new Date()) {
  if (!user) return false;

  // 1. Founders have lifetime verification entitlement
  if (isFounder(user)) {
    return true;
  }

  // 2. Ordinary subscriber check:
  const sub = user.verificationSubscription;
  if (!sub) return false;

  // Subscription must not be cancelled/deactivated
  if (sub.active === false) {
    return false;
  }

  // Must have a valid expiration date
  if (!sub.expiresAt) {
    return false;
  }

  const expiresAt = new Date(sub.expiresAt);
  if (isNaN(expiresAt.getTime())) {
    return false;
  }

  // On until its end date, plus the 2-day grace while an auto-renewal payment is still due.
  return badgeEndsAt(sub).getTime() > now.getTime();
}

// When auto-renew is on and the payment doesn't go through on the due date, the badge stays for 2 more days.
const GRACE_DAYS = 2;
const GRACE_MS = GRACE_DAYS * 24 * 60 * 60 * 1000;

/** The moment the badge actually goes off: the end date, or end date + grace if auto-renew is on. */
function badgeEndsAt(sub) {
  const expiresAt = new Date(sub?.expiresAt);
  if (isNaN(expiresAt.getTime())) return new Date(0);
  if (sub?.autoRenew === true && !isPermanentExpiry(expiresAt)) return new Date(expiresAt.getTime() + GRACE_MS);
  return expiresAt;
}

/** Due date passed, auto-renew on, payment not in yet. */
function isInGrace(sub, now = new Date()) {
  if (!sub?.expiresAt || sub.active === false || sub.autoRenew !== true) return false;
  const t = new Date(sub.expiresAt).getTime();
  return t <= now.getTime() && now.getTime() < t + GRACE_MS;
}

/** n calendar months later, on the given day of the month (clamped: the 31st becomes the 30th or 28th/29th). */
function addMonthsOnDay(from, n, day) {
  const d = new Date(from);
  const target = Number.isInteger(day) && day >= 1 && day <= 31 ? day : d.getUTCDate();
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(target, last));
  return out;
}

// Badge plans. Monthly is the base price; the longer plans are cheaper per month.
const MONTHLY_PRICE = 1;
const PLANS = {
  monthly: { id: 'monthly', months: 1, price: 1, label: '1 month' },
  half_year: { id: 'half_year', months: 6, price: 5.5, label: '6 months' },
  yearly: { id: 'yearly', months: 12, price: 10, label: '1 year' }
};
for (const p of Object.values(PLANS)) {
  p.savePercent = Math.round((1 - p.price / (p.months * MONTHLY_PRICE)) * 100);
}
const planOf = (id) => PLANS[id] || PLANS.monthly;

/**
 * Get comprehensive verification details for API responses
 *
 * @param {object} user - User document or lean object
 * @param {Date} [now] - Current timestamp (default: new Date())
 * @returns {object}
 */
function getVerificationDetails(user, now = new Date()) {
  if (!user) {
    return {
      isVerified: false,
      isFounder: false,
      expiresAt: null,
      active: false,
      status: 'none'
    };
  }

  const founder = isFounder(user);
  if (founder) {
    return {
      isVerified: true,
      isFounder: true,
      expiresAt: null,
      active: true,
      status: 'founder',
      lifetime: true
    };
  }

  const sub = user.verificationSubscription;
  const expiresAt = sub?.expiresAt ? new Date(sub.expiresAt) : null;
  const hasValidExpiry = expiresAt && !isNaN(expiresAt.getTime());
  const isExpired = hasValidExpiry ? badgeEndsAt(sub).getTime() <= now.getTime() : true;
  const isVerified = !isExpired && sub?.active !== false && hasValidExpiry;
  const permanent = isVerified && isPermanentExpiry(expiresAt);

  return {
    isVerified,
    isFounder: false,
    expiresAt: hasValidExpiry && !permanent ? expiresAt.toISOString() : null,
    active: isVerified,
    lifetime: permanent,
    status: isVerified ? 'active' : (isExpired && sub ? 'expired' : 'none'),
    autoRenew: sub?.autoRenew || false,
    plan: planOf(sub?.plan).id,
    inGrace: isVerified && !permanent && isInGrace(sub, now),
    graceEndsAt: isVerified && !permanent && isInGrace(sub, now) ? badgeEndsAt(sub).toISOString() : null
  };
}

module.exports = {
  FOUNDER_IDS,
  FOUNDER_EMAILS,
  isFounder,
  isUserVerified,
  getVerificationDetails,
  addOneCalendarMonth,
  PERMANENT_UNTIL,
  isPermanentExpiry,
  GRACE_DAYS,
  GRACE_MS,
  badgeEndsAt,
  isInGrace,
  addMonthsOnDay,
  PLANS,
  planOf
};
