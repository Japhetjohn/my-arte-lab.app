const mongoose = require('mongoose');
const settlementService = require('./settlementService');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const { ErrorHandler } = require('../utils/errorHandler');
const {
  FOUNDER_IDS,
  FOUNDER_EMAILS,
  isFounder,
  isUserVerified,
  getVerificationDetails,
  addOneCalendarMonth
} = require('../utils/verificationHelper');
const ledgerService = require('./ledgerService');
const emailService = require('./emailService');
const emailTemplates = require('../utils/emailTemplates');

const fmtDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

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

const VERIFICATION_PRICE = 1.00; // 1 USDC per month
const VERIFICATION_CURRENCY = 'USDC';

function generateTransactionId() {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 10).toUpperCase();
  return `TXN-VER-${timestamp}-${random}`;
}

class VerificationService {
  /**
   * Subscribe or renew user verification badge ($1 USDC/month)
   * Deducts $1 from wallet, creates completed transaction, updates subscription expiration.
   */
  async subscribe(userId, { renewal = false, expectedExpiry = null } = {}) {
    // The user pays exactly 1 USDC. It is sent from their wallet to the MyArteLab wallet, and the
    // network cost of that transfer comes out of the 1 USDC (MyArteLab receives 1 USDC minus it).
    const networkFee = await settlementService.quoteNetworkFee(userId, [VERIFICATION_PRICE]);
    if (!(networkFee < VERIFICATION_PRICE)) {
      throw new ErrorHandler('Verification is not available right now. Try again later.', 503);
    }
    const total = VERIFICATION_PRICE;
    const toMyArteLab = Math.floor((VERIFICATION_PRICE - networkFee) * 1e6) / 1e6;
    await settlementService.assertBacked(userId, total);

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const user = await User.findById(userId).session(session);
      if (!user) {
        throw new ErrorHandler('User not found', 404);
      }

      // Founders have permanent lifetime verification; no payment required
      if (isFounder(user)) {
        throw new ErrorHandler('As a platform founder, you have permanent lifetime verification access', 400);
      }

      const now = new Date();
      const currentExpiry = user.verificationSubscription?.expiresAt ? new Date(user.verificationSubscription.expiresAt) : null;

      // A renewal is for one exact period. If the end date moved (already renewed elsewhere), skip it.
      if (renewal && (!currentExpiry || !expectedExpiry || currentExpiry.getTime() !== new Date(expectedExpiry).getTime())) {
        throw new ErrorHandler('Already renewed', 409);
      }
      const isCurrentlyActive = user.verificationSubscription?.active && currentExpiry && currentExpiry > now;

      // Prevent spamming renewals if already extended for more than 35 days
      if (isCurrentlyActive && currentExpiry.getTime() > now.getTime() + 35 * 24 * 60 * 60 * 1000) {
        throw new ErrorHandler('Your verification subscription is already extended', 400);
      }

      // Calculate new expiration date (exact 1 calendar month later)
      let newExpiresAt;
      if (isCurrentlyActive) {
        // Extend from the existing expiration timestamp
        newExpiresAt = addOneCalendarMonth(currentExpiry);
      } else {
        // Fresh subscription or renewing after expiration
        newExpiresAt = addOneCalendarMonth(now);
      }

      // Spendable = ledger balance minus withdrawal reservations. Escrowed booking payments were
      // already deducted from the ledger balance when paid, so they are not subtracted again.
      const liveBalance = Math.max(0, ledgerService.getSpendableBalance(user));

      if (liveBalance < total) {
        throw new ErrorHandler(settlementService.notEnoughMessage(liveBalance), 400);
      }

      // Atomic balance update: decrement both wallet.balance and balance
      // Only if the end date is still the one read above, so two payments can never buy the same month.
      const userUpdate = await User.findOneAndUpdate(
        { _id: userId, 'verificationSubscription.expiresAt': currentExpiry, ...ledgerService.spendableAtLeast(total) },
        {
          $inc: {
            'wallet.balance': -total,
            'balance': -total
          },
          $set: {
            'wallet.lastUpdated': now,
            'lastUpdated': now,
            isVerified: true,
            'verificationSubscription.active': true,
            'verificationSubscription.subscribedAt': user.verificationSubscription?.subscribedAt || now,
            'verificationSubscription.expiresAt': newExpiresAt,
            'verificationSubscription.lastRenewalAt': now,
            'verificationSubscription.autoRenew': true,
            'verificationSubscription.source': 'paid'
          },
          $unset: { 'verificationSubscription.renewalNoticeFor': 1 }
        },
        { session, new: true }
      );

      if (!userUpdate) {
        throw new ErrorHandler(settlementService.notEnoughMessage(0), 400);
      }
      await require('./ledgerService').roundUserBalances(userId, session);

      // Create authoritative completed verification transaction
      const verificationTxId = generateTransactionId();
      const [feeTx] = await Transaction.create([{
        transactionId: verificationTxId,
        user: userId,
        type: 'verification',
        amount: VERIFICATION_PRICE,
        currency: VERIFICATION_CURRENCY,
        // Paid out of the 1 USDC (not on top): kept for the records, never shown as an extra charge.
        networkFee: 0,
        status: 'completed',
        description: renewal ? 'Verified badge renewal (1 month)' : 'Verified badge (1 month)',
        completedAt: now,
        metadata: {
          plan: 'monthly',
          ...(renewal ? { autoRenewal: true } : {}),
          expiresAt: newExpiresAt.toISOString(),
          notes: 'Platform verification subscription',
          networkCost: networkFee,
          toMyArteLab
        }
      }], { session });

      // Send the fee on-chain to the MyArteLab wallet (exactly once, after commit).
      const settlementKey = await settlementService.record({
        kind: 'verification',
        ref: feeTx._id,
        client: userId,
        creator: userId,
        amount: VERIFICATION_PRICE,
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

  /**
   * Turn auto-renew on or off. Off keeps the badge until the end date; it is not removed early.
   */
  async setAutoRenew(userId, on) {
    const user = await User.findById(userId);
    if (!user) {
      throw new ErrorHandler('User not found', 404);
    }
    if (isFounder(user)) {
      throw new ErrorHandler('Your badge is permanent', 400);
    }
    const details = getVerificationDetails(user);
    if (details.lifetime) {
      throw new ErrorHandler('Your badge is permanent', 400);
    }
    if (!details.isVerified || !details.expiresAt) {
      throw new ErrorHandler("You don't have a verified badge right now", 400);
    }

    user.verificationSubscription.autoRenew = Boolean(on);
    if (!on) user.verificationSubscription.renewalNoticeFor = undefined;
    await user.save({ validateBeforeSave: false });

    return {
      success: true,
      autoRenew: Boolean(on),
      expiresAt: user.verificationSubscription.expiresAt,
      message: on ? 'Auto-renew is on' : `Auto-renew is off. Your badge stays on until ${fmtDate(user.verificationSubscription.expiresAt)}.`
    };
  }

  /** Kept for the old DELETE /cancel route: turns auto-renew off (the badge stays until its end date). */
  async cancel(userId) {
    return this.setAutoRenew(userId, false);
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
        autoRenew: details.autoRenew || false
      },
      price: VERIFICATION_PRICE,
      currency: VERIFICATION_CURRENCY
    };
  }

  /**
   * Turn off badges whose end date has passed. Each user whose badge ends here gets one email inviting
   * them to resubscribe (only the server that switches the badge off sends it).
   */
  async syncExpiredSubscriptions() {
    const now = new Date();
    const founderObjectIds = Array.from(FOUNDER_IDS).map(id => new mongoose.Types.ObjectId(id));
    const founderEmails = Array.from(FOUNDER_EMAILS);
    const notFounder = { _id: { $nin: founderObjectIds }, email: { $nin: founderEmails } };

    const ending = await User.find({
      ...notFounder,
      'verificationSubscription.active': true,
      'verificationSubscription.expiresAt': { $lte: now }
    }).select('_id').limit(500).lean();

    let ended = 0;
    for (const { _id } of ending) {
      // eslint-disable-next-line no-await-in-loop
      const user = await User.findOneAndUpdate(
        { _id, 'verificationSubscription.active': true, 'verificationSubscription.expiresAt': { $lte: now } },
        { $set: { isVerified: false, 'verificationSubscription.active': false, 'verificationSubscription.autoRenew': false }, $unset: { 'verificationSubscription.renewalNoticeFor': 1 } },
        { new: true }
      ).select('firstName email');
      if (!user) continue;
      ended++;
      // eslint-disable-next-line no-await-in-loop
      await tell(user, 'Your verified badge has ended', 'Get verified again to bring it back.', {
        subject: 'Your verified badge has ended',
        html: emailTemplates.badgeEnded({ firstName: user.firstName, resubscribeUrl: `/creator/${user._id}?verify=1` })
      });
    }

    // Leftovers: verified flag still on for a badge that is already off.
    const result = await User.updateMany(
      {
        ...notFounder,
        $or: [
          { 'verificationSubscription.expiresAt': { $lte: now }, isVerified: true },
          { 'verificationSubscription.active': false, isVerified: true }
        ]
      },
      { $set: { isVerified: false, 'verificationSubscription.active': false } }
    );

    const total = ended + result.modifiedCount;
    if (total > 0) {
      console.log(`[Verification] Switched off ${total} ended badge(s)`);
    }
    return total;
  }

  /**
   * Renew badges with auto-renew on that end within 24 hours: exactly 1 USDC from the user's wallet.
   * Not enough in the wallet: one email asking to add funds; it keeps trying every hour until the end date.
   * Run this on one server only.
   */
  async processAutoRenewals() {
    const now = new Date();
    const renewalWindow = new Date(now.getTime() + 24 * 60 * 60 * 1000); // Within 24 hours of expiry
    const founderObjectIds = Array.from(FOUNDER_IDS).map(id => new mongoose.Types.ObjectId(id));
    const founderEmails = Array.from(FOUNDER_EMAILS);

    const usersToRenew = await User.find({
      _id: { $nin: founderObjectIds },
      email: { $nin: founderEmails },
      'verificationSubscription.active': true,
      'verificationSubscription.autoRenew': true,
      'verificationSubscription.expiresAt': { $lte: renewalWindow, $gt: now }
    });

    let renewedCount = 0;
    for (const user of usersToRenew) {
      const expiresAt = user.verificationSubscription.expiresAt;
      try {
        const availableBalance = Math.max(0, ledgerService.getSpendableBalance(user));

        if (availableBalance >= VERIFICATION_PRICE) {
          // eslint-disable-next-line no-await-in-loop
          const res = await this.subscribe(user._id, { renewal: true, expectedExpiry: expiresAt });
          renewedCount++;
          // eslint-disable-next-line no-await-in-loop
          await tell(user, 'Verified badge renewed', `Paid ${VERIFICATION_PRICE} USDC. Next renewal ${fmtDate(res.expiresAt)}.`, {
            subject: 'Your verified badge renewed',
            html: emailTemplates.badgeRenewed({ firstName: user.firstName, amount: VERIFICATION_PRICE, nextRenewal: fmtDate(res.expiresAt) })
          });
        } else {
          // Tell them once for this end date, then keep trying until it passes.
          const sent = user.verificationSubscription.renewalNoticeFor;
          if (sent && new Date(sent).getTime() === new Date(expiresAt).getTime()) continue;
          // eslint-disable-next-line no-await-in-loop
          const marked = await User.updateOne(
            { _id: user._id, 'verificationSubscription.expiresAt': expiresAt, 'verificationSubscription.renewalNoticeFor': { $ne: expiresAt } },
            { $set: { 'verificationSubscription.renewalNoticeFor': expiresAt } }
          );
          if (!marked.modifiedCount) continue;
          // eslint-disable-next-line no-await-in-loop
          await tell(user, "Couldn't renew your verified badge", `Add ${VERIFICATION_PRICE} USDC before ${fmtDate(expiresAt)} to keep it.`, {
            subject: "We couldn't renew your verified badge",
            html: emailTemplates.badgeRenewalFailed({ firstName: user.firstName, amount: VERIFICATION_PRICE, endsOn: fmtDate(expiresAt) })
          });
        }
      } catch (error) {
        if (error.statusCode !== 409) console.error(`[VerificationRenewal] Failed for user ${user._id}:`, error.message);
      }
    }

    if (renewedCount > 0) {
      console.log(`[VerificationRenewal] Auto-renewed ${renewedCount} subscription(s)`);
    }

    return renewedCount;
  }
}

module.exports = new VerificationService();
