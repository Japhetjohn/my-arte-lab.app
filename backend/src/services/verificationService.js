const mongoose = require('mongoose');
const settlementService = require('./settlementService');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const { ErrorHandler } = require('../utils/errorHandler');
const {
  FOUNDER_IDS,
  FOUNDER_EMAILS,
  isFounder,
  getVerificationDetails,
  isPermanentExpiry,
  isInGrace,
  badgeEndsAt,
  addMonthsOnDay,
  GRACE_MS,
  PLANS,
  planOf
} = require('../utils/verificationHelper');
const ledgerService = require('./ledgerService');
const emailService = require('./emailService');
const emailTemplates = require('../utils/emailTemplates');

const VERIFICATION_CURRENCY = 'USDC';
const DAY = 24 * 60 * 60 * 1000;

const fmtDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const usdc = (n) => `${Number(n)} USDC`;

/** In-app notice and email. Best effort: a failed email never undoes a payment or a status change. */
async function tell(user, title, message, email) {
  try {
    await require('./notificationService').createNotification({ user: user._id, type: 'system', title, message, link: '/settings' });
  } catch { /* best effort */ }
  if (!user.email) return;
  try {
    await emailService.sendCustomEmail({ to: user.email, ...email });
  } catch (err) {
    console.error('[Verification] email failed:', err.message);
  }
}

function generateTransactionId() {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 10).toUpperCase();
  return `TXN-VER-${timestamp}-${random}`;
}

const notFounder = () => ({
  _id: { $nin: Array.from(FOUNDER_IDS).map((id) => new mongoose.Types.ObjectId(id)) },
  email: { $nin: Array.from(FOUNDER_EMAILS) }
});

/** Badges that are fully over now: past the end date (auto-renew off) or past the 2-day grace (auto-renew on). */
const endedFilter = (now) => ({
  $or: [
    { 'verificationSubscription.autoRenew': { $ne: true }, 'verificationSubscription.expiresAt': { $lte: now } },
    { 'verificationSubscription.autoRenew': true, 'verificationSubscription.expiresAt': { $lte: new Date(now.getTime() - GRACE_MS) } }
  ]
});

const planList = () => Object.values(PLANS).map((p) => ({ id: p.id, months: p.months, price: p.price, label: p.label, savePercent: p.savePercent }));

class VerificationService {
  /**
   * Buy (or renew) the verified badge on a plan: 1 month 1 USDC, 6 months 5 USDC, 1 year 10 USDC.
   * The user pays exactly the plan price. It goes from their wallet to the MyArteLab wallet and the
   * network cost comes out of it (MyArteLab receives the price minus that cost).
   * A badge that is still on (or in its grace days) is extended from its end date, on the same day of
   * the month, so the date never drifts. A badge that has ended starts again from today.
   */
  async subscribe(userId, { plan = 'monthly', renewal = false, expectedExpiry = null } = {}) {
    if (!PLANS[plan]) throw new ErrorHandler('Choose a plan', 400);
    const chosen = PLANS[plan];
    const price = chosen.price;

    const networkFee = await settlementService.quoteNetworkFee(userId, [price]);
    if (!(networkFee < price)) {
      throw new ErrorHandler('Verification is not available right now. Try again later.', 503);
    }
    const toMyArteLab = Math.floor((price - networkFee) * 1e6) / 1e6;
    await settlementService.assertBacked(userId, price);

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const user = await User.findById(userId).session(session);
      if (!user) {
        throw new ErrorHandler('User not found', 404);
      }
      if (isFounder(user)) {
        throw new ErrorHandler('As a platform founder, you have permanent lifetime verification access', 400);
      }

      const sub = user.verificationSubscription || {};
      const now = new Date();
      const currentExpiry = sub.expiresAt ? new Date(sub.expiresAt) : null;
      if (currentExpiry && isPermanentExpiry(currentExpiry) && sub.active !== false) {
        throw new ErrorHandler('Your badge is permanent', 400);
      }

      // A renewal is for one exact period. If the end date moved (already renewed elsewhere), skip it.
      if (renewal && (!currentExpiry || !expectedExpiry || currentExpiry.getTime() !== new Date(expectedExpiry).getTime())) {
        throw new ErrorHandler('Already renewed', 409);
      }

      const running = sub.active !== false && !!currentExpiry && (currentExpiry > now || isInGrace(sub, now));
      // Paid well ahead already: change the plan for the next renewal instead of paying again now.
      if (!renewal && running && currentExpiry.getTime() > now.getTime() + 35 * DAY) {
        throw new ErrorHandler(`Your badge is on until ${fmtDate(currentExpiry)}. You can change your plan in Settings.`, 400);
      }

      const anchor = running ? currentExpiry : now;
      const renewDay = running ? (sub.renewDay || currentExpiry.getUTCDate()) : now.getUTCDate();
      const newExpiresAt = addMonthsOnDay(anchor, chosen.months, renewDay);

      // Spendable = ledger balance minus withdrawal reservations.
      const liveBalance = Math.max(0, ledgerService.getSpendableBalance(user));
      if (liveBalance < price) {
        throw new ErrorHandler(settlementService.notEnoughMessage(liveBalance), 400);
      }

      // Only if the end date is still the one read above, so two payments can never buy the same period.
      const userUpdate = await User.findOneAndUpdate(
        { _id: userId, 'verificationSubscription.expiresAt': currentExpiry, ...ledgerService.spendableAtLeast(price) },
        {
          $inc: { 'wallet.balance': -price, balance: -price },
          $set: {
            'wallet.lastUpdated': now,
            lastUpdated: now,
            isVerified: true,
            'verificationSubscription.active': true,
            'verificationSubscription.subscribedAt': running ? (sub.subscribedAt || now) : now,
            'verificationSubscription.expiresAt': newExpiresAt,
            'verificationSubscription.lastRenewalAt': now,
            'verificationSubscription.autoRenew': true,
            'verificationSubscription.source': 'paid',
            'verificationSubscription.plan': chosen.id,
            'verificationSubscription.renewDay': renewDay
          },
          $unset: { 'verificationSubscription.renewalNoticeFor': 1, 'verificationSubscription.renewalReminderFor': 1 }
        },
        { session, new: true }
      );

      if (!userUpdate) {
        throw new ErrorHandler(settlementService.notEnoughMessage(0), 400);
      }
      await ledgerService.roundUserBalances(userId, session);

      const [feeTx] = await Transaction.create([{
        transactionId: generateTransactionId(),
        user: userId,
        type: 'verification',
        amount: price,
        currency: VERIFICATION_CURRENCY,
        // Paid out of the price (not on top): kept for the records, never shown as an extra charge.
        networkFee: 0,
        status: 'completed',
        description: `${renewal ? 'Verified badge renewal' : 'Verified badge'} (${chosen.label})`,
        completedAt: now,
        metadata: {
          plan: chosen.id,
          months: chosen.months,
          ...(renewal ? { autoRenewal: true } : {}),
          expiresAt: newExpiresAt.toISOString(),
          notes: 'Platform verification subscription',
          networkCost: networkFee,
          toMyArteLab
        }
      }], { session });

      // Send the payment on-chain to the MyArteLab wallet (exactly once, after commit).
      const settlementKey = await settlementService.record({
        kind: 'verification',
        ref: feeTx._id,
        client: userId,
        creator: userId,
        amount: price,
        creatorAmount: 0,
        platformFee: toMyArteLab,
        networkFee
      }, session);

      await session.commitTransaction();
      settlementService.kick(settlementKey);

      return {
        success: true,
        message: 'Verification subscription activated successfully',
        expiresAt: userUpdate.verificationSubscription.expiresAt,
        plan: chosen.id,
        price,
        autoRenew: true,
        balance: userUpdate.wallet.balance
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async _ownMonthlyBadge(userId) {
    const user = await User.findById(userId);
    if (!user) throw new ErrorHandler('User not found', 404);
    if (isFounder(user)) throw new ErrorHandler('Your badge is permanent', 400);
    const details = getVerificationDetails(user);
    if (details.lifetime) throw new ErrorHandler('Your badge is permanent', 400);
    if (!details.isVerified || !details.expiresAt) throw new ErrorHandler("You don't have a verified badge right now", 400);
    return user;
  }

  /**
   * Turn auto-renew on or off. Off: the badge ends on its end date (no grace days), never earlier.
   */
  async setAutoRenew(userId, on) {
    const user = await this._ownMonthlyBadge(userId);
    const sub = user.verificationSubscription;
    // In the grace days the end date has passed: turning it off ends the badge now.
    const endsNow = !on && new Date(sub.expiresAt) <= new Date();
    sub.autoRenew = Boolean(on);
    sub.renewalNoticeFor = undefined;
    sub.renewalReminderFor = undefined;
    if (endsNow) {
      sub.active = false;
      user.isVerified = false;
    }
    await user.save({ validateBeforeSave: false });

    return {
      success: true,
      autoRenew: Boolean(on),
      active: !endsNow,
      plan: planOf(sub.plan).id,
      expiresAt: sub.expiresAt,
      message: on
        ? 'Auto-renew is on'
        : endsNow ? 'Your badge has ended.' : `Auto-renew is off. Your badge stays on until ${fmtDate(sub.expiresAt)}.`
    };
  }

  /** Kept for the old DELETE /cancel route: turns auto-renew off (the badge stays until its end date). */
  async cancel(userId) {
    return this.setAutoRenew(userId, false);
  }

  /** Choose the plan the next renewal uses. Nothing is charged now. */
  async setPlan(userId, plan) {
    if (!PLANS[plan]) throw new ErrorHandler('Choose a plan', 400);
    const user = await this._ownMonthlyBadge(userId);
    user.verificationSubscription.plan = plan;
    await user.save({ validateBeforeSave: false });
    return {
      success: true,
      plan,
      autoRenew: user.verificationSubscription.autoRenew === true,
      expiresAt: user.verificationSubscription.expiresAt,
      message: `Renews as ${PLANS[plan].label} for ${usdc(PLANS[plan].price)}`
    };
  }

  /**
   * Get verification status - computed authoritatively on-the-fly
   */
  async getStatus(userId) {
    const user = await User.findById(userId).select('name email isVerified isFounder verificationSubscription wallet.balance');
    if (!user) {
      throw new ErrorHandler('User not found', 404);
    }

    const details = getVerificationDetails(user);

    return {
      isVerified: details.isVerified,
      isFounder: details.isFounder,
      subscription: {
        active: details.active,
        subscribedAt: user.verificationSubscription?.subscribedAt,
        expiresAt: details.expiresAt,
        lifetime: details.isFounder || !!details.lifetime,
        autoRenew: details.autoRenew || false,
        plan: details.plan,
        inGrace: !!details.inGrace,
        graceEndsAt: details.graceEndsAt
      },
      plans: planList(),
      price: PLANS.monthly.price,
      currency: VERIFICATION_CURRENCY
    };
  }

  /**
   * Switch off badges that are over (end date passed with auto-renew off, or 2 grace days passed with
   * auto-renew on). Each user gets one email inviting them to resubscribe (only the server that switches
   * the badge off sends it).
   */
  async syncExpiredSubscriptions() {
    const now = new Date();
    const ending = await User.find({ ...notFounder(), 'verificationSubscription.active': true, ...endedFilter(now) })
      .select('_id').limit(500).lean();

    let ended = 0;
    for (const { _id } of ending) {
      // eslint-disable-next-line no-await-in-loop
      const user = await User.findOneAndUpdate(
        { _id, 'verificationSubscription.active': true, ...endedFilter(now) },
        {
          $set: { isVerified: false, 'verificationSubscription.active': false, 'verificationSubscription.autoRenew': false },
          $unset: { 'verificationSubscription.renewalNoticeFor': 1, 'verificationSubscription.renewalReminderFor': 1 }
        },
        { new: true }
      ).select('firstName email');
      if (!user) continue;
      ended++;
      // eslint-disable-next-line no-await-in-loop
      await tell(user, 'Your verified badge has ended', 'Resubscribe to get it back.', {
        subject: 'Your verified badge has ended',
        html: emailTemplates.badgeEnded({ firstName: user.firstName, resubscribeUrl: `/creator/${user._id}?verify=1` })
      });
    }

    // Leftovers: verified flag still on for a badge that is already off.
    const result = await User.updateMany(
      { ...notFounder(), isVerified: true, $or: [{ 'verificationSubscription.active': false }, ...endedFilter(now).$or] },
      { $set: { isVerified: false, 'verificationSubscription.active': false } }
    );

    const total = ended + result.modifiedCount;
    if (total > 0) {
      console.log(`[Verification] Switched off ${total} ended badge(s)`);
    }
    return total;
  }

  /**
   * Auto-renew: from 24 hours before the end date until the 2 grace days are over, try to take the plan
   * price from the wallet every hour. Once the due date passes without payment the user gets an email
   * ("your payment didn't go through"), and a last-day reminder before the badge comes off.
   * Run this on one server only.
   */
  async processAutoRenewals() {
    const now = new Date();
    const usersToRenew = await User.find({
      ...notFounder(),
      'verificationSubscription.active': true,
      'verificationSubscription.autoRenew': true,
      'verificationSubscription.expiresAt': { $lte: new Date(now.getTime() + DAY), $gt: new Date(now.getTime() - GRACE_MS) }
    });

    let renewedCount = 0;
    for (const user of usersToRenew) {
      const sub = user.verificationSubscription;
      const expiresAt = sub.expiresAt;
      const plan = planOf(sub.plan);
      const due = new Date(expiresAt) <= now;
      let paid = false;
      try {
        if (Math.max(0, ledgerService.getSpendableBalance(user)) >= plan.price) {
          // eslint-disable-next-line no-await-in-loop
          const res = await this.subscribe(user._id, { plan: plan.id, renewal: true, expectedExpiry: expiresAt });
          paid = true;
          renewedCount++;
          // eslint-disable-next-line no-await-in-loop
          await tell(user, 'Verified badge renewed', `Paid ${usdc(plan.price)}. Next renewal ${fmtDate(res.expiresAt)}.`, {
            subject: 'Your verified badge renewed',
            html: emailTemplates.badgeRenewed({ firstName: user.firstName, amount: plan.price, plan: plan.label, nextRenewal: fmtDate(res.expiresAt) })
          });
        }
      } catch (error) {
        if (error.statusCode === 409) continue;
        console.error(`[VerificationRenewal] Failed for user ${user._id}:`, error.message);
      }
      if (paid || !due) continue;

      // Due and not paid: badge stays for the grace days. Tell them on the due date, then on the last day.
      const graceEnds = badgeEndsAt(sub);
      const lastDay = now.getTime() >= graceEnds.getTime() - DAY;
      const field = lastDay ? 'renewalReminderFor' : 'renewalNoticeFor';
      // eslint-disable-next-line no-await-in-loop
      const marked = await User.updateOne(
        { _id: user._id, 'verificationSubscription.expiresAt': expiresAt, [`verificationSubscription.${field}`]: { $ne: expiresAt } },
        { $set: { [`verificationSubscription.${field}`]: expiresAt, ...(lastDay ? { 'verificationSubscription.renewalNoticeFor': expiresAt } : {}) } }
      );
      if (!marked.modifiedCount) continue;
      const args = { firstName: user.firstName, amount: plan.price, plan: plan.label, keepUntil: fmtDate(graceEnds) };
      // eslint-disable-next-line no-await-in-loop
      await tell(
        user,
        lastDay ? 'Last day to keep your verified badge' : "Your badge payment didn't go through",
        `Add ${usdc(plan.price)} to your wallet by ${args.keepUntil} to keep your badge.`,
        lastDay
          ? { subject: 'Last day to keep your verified badge', html: emailTemplates.badgeRenewalReminder(args) }
          : { subject: "Your badge payment didn't go through", html: emailTemplates.badgeRenewalFailed(args) }
      );
    }

    if (renewedCount > 0) {
      console.log(`[VerificationRenewal] Auto-renewed ${renewedCount} subscription(s)`);
    }
    return renewedCount;
  }
}

module.exports = new VerificationService();
