const mongoose = require('mongoose');
const crypto = require('crypto');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const FundingTransaction = require('../models/FundingTransaction');

/**
 * Spendable (available) balance, as one expression used everywhere:
 *   ledger balance (wallet.balance, falling back to legacy balance) − amount reserved for withdrawals.
 * Escrowed booking/project payments are already debited from wallet.balance when paid, so they must
 * NOT be subtracted again.
 */
const SPENDABLE_EXPR = {
  $subtract: [
    { $ifNull: ['$wallet.balance', '$balance'] },
    { $ifNull: ['$wallet.pendingWithdrawal', 0] }
  ]
};

/**
 * Removes floating-point noise from balance fields atomically (single-document update pipeline),
 * instead of a read-then-$set that could overwrite a concurrent update (lost update) or clamp a
 * negative balance to zero and hide an accounting error.
 */
const ROUND_BALANCES_PIPELINE = [
  {
    $set: {
      'wallet.balance': { $round: [{ $ifNull: ['$wallet.balance', 0] }, 6] },
      balance: { $round: [{ $ifNull: ['$balance', 0] }, 6] },
      'wallet.pendingWithdrawal': { $round: [{ $ifNull: ['$wallet.pendingWithdrawal', 0] }, 6] },
      pendingWithdrawal: { $round: [{ $ifNull: ['$pendingWithdrawal', 0] }, 6] }
    }
  }
];

class LedgerService {
  /** Mongo filter fragment: spendable balance (balance − pendingWithdrawal) >= amount. */
  spendableAtLeast(amount) {
    return { $expr: { $gte: [SPENDABLE_EXPR, amount] } };
  }

  /** Spendable balance of a loaded user document (same definition as spendableAtLeast). */
  getSpendableBalance(userDoc) {
    if (!userDoc) return 0;
    const bal = userDoc.wallet?.balance ?? userDoc.balance ?? 0;
    const pending = userDoc.wallet?.pendingWithdrawal ?? 0;
    return Math.max(0, parseFloat(((Number(bal) || 0) - (Number(pending) || 0)).toFixed(6)));
  }

  async roundUserBalances(userId, session = null) {
    await User.updateOne({ _id: userId }, ROUND_BALANCES_PIPELINE, session ? { session } : {});
  }

  /**
   * Keeps the user-visible ledger Transaction for a withdrawal in step with its lifecycle, so pending,
   * completed and failed withdrawals all appear in history. Only 'completed' rows count towards
   * calculateAuthoritativeBalance, so pending/failed rows never change balances.
   */
  async upsertWithdrawalLedgerRecord(withdrawalTx, status, extra = {}) {
    const amount = parseFloat(Number(withdrawalTx.amountUsdc).toFixed(6));
    const update = {
      status,
      amount,
      netAmount: amount,
      currency: 'USDC',
      ...(status === 'completed' ? { completedAt: new Date() } : {}),
      ...(status === 'failed' ? { failedAt: new Date() } : {}),
      ...extra
    };
    const existing = await Transaction.findOneAndUpdate(
      { user: withdrawalTx.user, reference: withdrawalTx.reference, type: 'withdrawal' },
      { $set: update },
      { new: true }
    );
    if (existing) return existing;

    const timestamp = Date.now().toString(36).toUpperCase();
    const random = crypto.randomBytes(3).toString('hex').toUpperCase();
    return Transaction.create({
      transactionId: `TXN-WD-${timestamp}-${random}`,
      user: withdrawalTx.user,
      type: 'withdrawal',
      reference: withdrawalTx.reference,
      paymentMethod: (withdrawalTx.payoutChannel === 'MOBILEMONEY' || withdrawalTx.payoutChannel === 'MOBILE_MONEY') ? 'mobile_money' : 'bank_transfer',
      description: `Switch Offramp Payout: ${amount} USDC -> ${withdrawalTx.destinationAmount ?? '?'} ${withdrawalTx.destinationCurrency || ''}`.trim(),
      blockchainNetwork: 'SOLANA',
      metadata: {
        provider: 'switch',
        withdrawalTransactionId: withdrawalTx._id,
        destinationCurrency: withdrawalTx.destinationCurrency,
        destinationAmount: withdrawalTx.destinationAmount,
        exchangeRate: withdrawalTx.exchangeRate,
        payoutChannel: withdrawalTx.payoutChannel,
        country: withdrawalTx.destinationCountry,
        switchReference: withdrawalTx.switchReference
      },
      ...update
    });
  }

  /**
   * Credit on-ramp funding deposit to user balance atomically and idempotently.
   * Ensures exactly-once balance increment at the database query level.
   * 
   * @param {Object} fundingTx FundingTransaction document or object with _id
   * @returns {Promise<{ credited: boolean, alreadyCredited?: boolean, amount?: number, ledgerTx?: Object, reference?: string }>}
   */
  async creditFundingDeposit(fundingTx) {
    if (!fundingTx || !fundingTx._id) {
      throw new Error('Valid funding transaction record is required for ledger crediting');
    }

    // 1. Query-level atomic guard: update only if isCredited is false
    const lockedFundingTx = await FundingTransaction.findOneAndUpdate(
      {
        _id: fundingTx._id,
        isCredited: false
      },
      {
        $set: {
          isCredited: true,
          creditedAt: new Date(),
          status: 'completed',
          switchStatus: 'COMPLETED'
        }
      },
      { new: true }
    );

    // If lockedFundingTx is null, it was already credited by a prior webhook/request
    if (!lockedFundingTx) {
      console.log(`[Ledger] Funding ${fundingTx.reference || fundingTx._id} is already credited. Preventing duplicate credit.`);
      return {
        credited: false,
        alreadyCredited: true,
        reference: fundingTx.reference
      };
    }

    const creditAmount = Number(lockedFundingTx.quotedUsdcAmount);
    if (!creditAmount || creditAmount <= 0) {
      console.error(`[Ledger] Invalid quotedUsdcAmount for funding ${lockedFundingTx.reference}: ${creditAmount}`);
      throw new Error(`Invalid deposit credit amount: ${creditAmount}`);
    }

    // 2. Find existing pending transaction or create authoritative completed transaction in the ledger
    let ledgerTx = await Transaction.findOne({
      user: lockedFundingTx.user,
      $or: [
        { reference: lockedFundingTx.reference },
        { 'metadata.fundingTransactionId': lockedFundingTx._id },
        { 'metadata.switchReference': lockedFundingTx.switchReference }
      ]
    });

    if (ledgerTx) {
      ledgerTx.status = 'completed';
      ledgerTx.amount = creditAmount;
      ledgerTx.netAmount = creditAmount;
      ledgerTx.currency = 'USDC';
      ledgerTx.completedAt = new Date();
      if (!ledgerTx.metadata) ledgerTx.metadata = {};
      ledgerTx.metadata.provider = 'switch';
      ledgerTx.metadata.fundingTransactionId = lockedFundingTx._id;
      ledgerTx.metadata.fiatCurrency = lockedFundingTx.fiatCurrency;
      ledgerTx.metadata.fiatAmount = lockedFundingTx.fiatAmount;
      ledgerTx.metadata.quoteRate = lockedFundingTx.quoteRate;
      ledgerTx.metadata.quotedUsdcAmount = creditAmount;
      ledgerTx.metadata.channel = lockedFundingTx.channel;
      ledgerTx.metadata.country = lockedFundingTx.country;
      ledgerTx.metadata.switchReference = lockedFundingTx.switchReference;
      await ledgerTx.save();
    } else {
      const timestamp = Date.now().toString(36).toUpperCase();
      const random = crypto.randomBytes(3).toString('hex').toUpperCase();
      const transactionId = `TXN-DEP-${timestamp}-${random}`;

      ledgerTx = await Transaction.create({
        transactionId,
        user: lockedFundingTx.user,
        type: 'deposit',
        amount: creditAmount,
        netAmount: creditAmount,
        currency: 'USDC',
        status: 'completed',
        reference: lockedFundingTx.reference,
        paymentMethod: lockedFundingTx.channel === 'MOBILEMONEY' ? 'mobile_money' : 'bank_transfer',
        description: `Switch Onramp: ${lockedFundingTx.fiatAmount} ${lockedFundingTx.fiatCurrency} -> ${creditAmount} USDC`,
        blockchainNetwork: 'SOLANA',
        toAddress: lockedFundingTx.destinationAddress,
        metadata: {
          provider: 'switch',
          fundingTransactionId: lockedFundingTx._id,
          fiatCurrency: lockedFundingTx.fiatCurrency,
          fiatAmount: lockedFundingTx.fiatAmount,
          quoteRate: lockedFundingTx.quoteRate,
          quotedUsdcAmount: creditAmount,
          channel: lockedFundingTx.channel,
          country: lockedFundingTx.country,
          switchReference: lockedFundingTx.switchReference
        },
        completedAt: new Date()
      });
    }

    // 3. Atomically update user balance: keep BOTH wallet.balance and user.balance in 100% lockstep
    const userUpdate = await User.findByIdAndUpdate(
      lockedFundingTx.user,
      {
        $inc: {
          'wallet.balance': creditAmount,
          'balance': creditAmount
        },
        $set: {
          'wallet.lastUpdated': new Date(),
          'lastUpdated': new Date()
        }
      },
      { new: true }
    );

    const finalTxId = ledgerTx?.transactionId || ledgerTx?._id || 'TXN-DEP';
    console.log(`[Ledger] Successfully credited ${creditAmount} USDC to user ${lockedFundingTx.user}. New balance: ${userUpdate?.wallet?.balance || userUpdate?.balance} USDC. LedgerTx: ${finalTxId}`);

    return {
      credited: true,
      amount: creditAmount,
      currency: 'USDC',
      reference: lockedFundingTx.reference,
      ledgerTx
    };
  }

  /**
   * Atomically reserves available USDC balance for an in-flight withdrawal.
   * Ensures availableBalance (wallet.balance - wallet.pendingWithdrawal) >= withdrawalAmount
   * and increments pendingWithdrawal in 100% atomic lockstep.
   * 
   * @param {string|ObjectId} userId
   * @param {number} amountUsdc
   * @returns {Promise<{ reserved: boolean, reservedAmount: number, availableBalance: number, pendingWithdrawal: number }>}
   */
  async reserveWithdrawalBalance(userId, amountUsdc) {
    const withdrawalAmount = parseFloat(Number(amountUsdc).toFixed(6));
    if (isNaN(withdrawalAmount) || withdrawalAmount <= 0) {
      const err = new Error('Valid positive withdrawal amount is required for balance reservation');
      err.status = 400;
      err.statusCode = 400;
      err.isOperational = true;
      throw err;
    }

    const userUpdate = await User.findOneAndUpdate(
      {
        _id: userId,
        $expr: {
          $gte: [
            {
              $subtract: [
                { $ifNull: ['$wallet.balance', '$balance'] },
                { $ifNull: ['$wallet.pendingWithdrawal', 0] }
              ]
            },
            withdrawalAmount
          ]
        }
      },
      {
        $inc: {
          'wallet.pendingWithdrawal': withdrawalAmount,
          'pendingWithdrawal': withdrawalAmount
        },
        $set: {
          'wallet.lastUpdated': new Date(),
          'lastUpdated': new Date()
        }
      },
      { new: true }
    );

    if (!userUpdate) {
      // Fetch user to provide exact discrepancy details
      const currentUser = await User.findById(userId);
      const curBal = currentUser?.wallet?.balance || currentUser?.balance || 0;
      const curPending = currentUser?.wallet?.pendingWithdrawal || currentUser?.pendingWithdrawal || 0;
      const available = Math.max(0, curBal - curPending);
      const err = new Error(`Insufficient available balance. Required: ${withdrawalAmount} USDC, Available: ${available} USDC`);
      err.status = 400;
      err.statusCode = 400;
      err.isOperational = true;
      throw err;
    }

    const authoritativeBal = userUpdate.wallet?.balance !== undefined ? userUpdate.wallet.balance : userUpdate.balance;
    const currentPending = userUpdate.wallet?.pendingWithdrawal !== undefined ? userUpdate.wallet.pendingWithdrawal : userUpdate.pendingWithdrawal;
    const availableBalance = Math.max(0, parseFloat((authoritativeBal - currentPending).toFixed(6)));

    console.log(`[Ledger] Reserved ${withdrawalAmount} USDC for user ${userId}. Pending: ${currentPending} USDC, Available: ${availableBalance} USDC`);

    return {
      reserved: true,
      reservedAmount: withdrawalAmount,
      availableBalance,
      pendingWithdrawal: currentPending
    };
  }

  /**
   * Atomically releases a previously reserved withdrawal amount back to available balance.
   * (Decrements pendingWithdrawal without altering wallet.balance).
   * 
   * @param {string|ObjectId} userId
   * @param {number} amountUsdc
   * @returns {Promise<{ released: boolean, releasedAmount: number, pendingWithdrawal: number }>}
   */
  async releaseWithdrawalReservation(userId, amountUsdc) {
    const releaseAmount = parseFloat(Number(amountUsdc).toFixed(6));
    if (isNaN(releaseAmount) || releaseAmount <= 0) {
      return { released: false, reason: 'Invalid release amount' };
    }

    const userUpdate = await User.findOneAndUpdate(
      {
        _id: userId,
        $expr: {
          $gte: [
            { $ifNull: ['$wallet.pendingWithdrawal', 0] },
            releaseAmount
          ]
        }
      },
      {
        $inc: {
          'wallet.pendingWithdrawal': -releaseAmount,
          'pendingWithdrawal': -releaseAmount
        },
        $set: {
          'wallet.lastUpdated': new Date(),
          'lastUpdated': new Date()
        }
      },
      { new: true }
    );

    // If less is reserved than this withdrawal's amount, the reservation is already inconsistent.
    // Never zero the field: whatever remains belongs to OTHER in-flight withdrawals. Leave it untouched
    // and surface the anomaly for manual reconciliation.
    if (!userUpdate) {
      const current = await User.findById(userId).select('wallet.pendingWithdrawal pendingWithdrawal');
      const currentPending = current?.wallet?.pendingWithdrawal ?? 0;
      console.error(`[Ledger] RESERVATION ANOMALY for user ${userId}: asked to release ${releaseAmount} USDC but only ${currentPending} USDC is reserved. Nothing changed; needs manual review.`);
      return {
        released: false,
        anomaly: true,
        releasedAmount: 0,
        pendingWithdrawal: currentPending
      };
    }

    await this.roundUserBalances(userId);
    const currentPending = userUpdate?.wallet?.pendingWithdrawal ?? 0;

    console.log(`[Ledger] Released ${releaseAmount} USDC reservation for user ${userId}. New pending: ${currentPending} USDC`);

    return {
      released: true,
      releasedAmount: releaseAmount,
      pendingWithdrawal: currentPending
    };
  }

  /**
   * Finalizes a withdrawal the provider has confirmed COMPLETED:
   * atomically debits wallet.balance and releases this withdrawal's own reservation, then marks the
   * history row completed. Exactly-once: only a withdrawal that is still in flight (reserved/processing)
   * can be settled, so a duplicate webhook or poll cannot debit twice.
   *
   * A COMPLETED report for a withdrawal that was already failed/reversed/cancelled (its reservation
   * already released) is NOT auto-debited: it is flagged for manual review, because debiting again
   * could take funds the user has since spent.
   *
   * @param {Object} withdrawalTx WithdrawalTransaction document or object
   * @returns {Promise<{ settled: boolean, alreadySettled?: boolean, needsReview?: boolean, amount?: number, ledgerTx?: Object }>}
   */
  async settleCompletedWithdrawal(withdrawalTx) {
    if (!withdrawalTx || !withdrawalTx._id) {
      throw new Error('Valid withdrawal transaction record is required for settlement');
    }

    const WithdrawalTransaction = require('../models/WithdrawalTransaction');
    const now = new Date();

    // 1. Atomic state transition guard: only in-flight withdrawals can settle.
    const lockedWithdrawalTx = await WithdrawalTransaction.findOneAndUpdate(
      { _id: withdrawalTx._id, status: { $in: ['reserved', 'processing'] } },
      {
        $set: {
          status: 'completed',
          switchStatus: 'COMPLETED',
          completedAt: now,
          'reservation.settledAt': now,
          'reservation.isReserved': false
        }
      },
      { new: false } // previous state: tells us whether this withdrawal still held a reservation
    );

    if (!lockedWithdrawalTx) {
      const current = await WithdrawalTransaction.findById(withdrawalTx._id);
      if (current && ['failed', 'reversed', 'cancelled'].includes(current.status)) {
        await WithdrawalTransaction.updateOne(
          { _id: current._id },
          { $set: { 'metadata.needsReview': true, 'metadata.reviewReason': `Provider reported COMPLETED after the withdrawal was marked ${current.status}; reservation was already released, so no automatic debit was made.` } }
        );
        console.error(`[Ledger] REVIEW: withdrawal ${current.reference} reported COMPLETED after being ${current.status}. Not auto-debited.`);
        return { settled: false, needsReview: true, reference: current.reference };
      }
      console.log(`[Ledger] Withdrawal ${withdrawalTx.reference || withdrawalTx._id} is already completed. Preventing duplicate debit.`);
      return { settled: false, alreadySettled: true, reference: withdrawalTx.reference };
    }

    // The payout amount plus the network fee Switch took from the wallet for it.
    const networkFee = parseFloat(Number(lockedWithdrawalTx.networkFeeUsdc || 0).toFixed(6));
    const settleAmount = parseFloat((Number(lockedWithdrawalTx.amountUsdc) + networkFee).toFixed(6));
    const wasReserved = lockedWithdrawalTx.reservation?.isReserved === true;

    // 2. Atomically debit the balance and release ONLY this withdrawal's reservation.
    const incPayload = { 'wallet.balance': -settleAmount, balance: -settleAmount };
    if (wasReserved) {
      incPayload['wallet.pendingWithdrawal'] = -settleAmount;
      incPayload.pendingWithdrawal = -settleAmount;
    }
    const userUpdate = await User.findByIdAndUpdate(
      lockedWithdrawalTx.user,
      { $inc: incPayload, $set: { 'wallet.lastUpdated': now, lastUpdated: now } },
      { new: true }
    );
    await this.roundUserBalances(lockedWithdrawalTx.user);

    // 3. History row: the pending row created at initiation becomes completed (or one is created).
    const ledgerTx = await this.upsertWithdrawalLedgerRecord(lockedWithdrawalTx, 'completed', {
      'metadata.fee': lockedWithdrawalTx.fee,
      'metadata.beneficiary': lockedWithdrawalTx.beneficiary,
      'metadata.switchReference': lockedWithdrawalTx.switchReference
    });
    if (networkFee > 0) {
      await Transaction.updateOne(
        { transactionId: `TXN-NF-${String(lockedWithdrawalTx.reference).replace(/[^A-Za-z0-9-]/g, '').slice(0, 48)}` },
        { $setOnInsert: {
          transactionId: `TXN-NF-${String(lockedWithdrawalTx.reference).replace(/[^A-Za-z0-9-]/g, '').slice(0, 48)}`,
          user: lockedWithdrawalTx.user, type: 'network_fee', amount: networkFee, currency: 'USDC', status: 'completed',
          reference: `${lockedWithdrawalTx.reference}-NF`, description: 'Network fee for withdrawal', completedAt: now
        } },
        { upsert: true }
      );
    }

    console.log(`[Ledger] Settled withdrawal of ${settleAmount} USDC for user ${lockedWithdrawalTx.user}. New balance: ${userUpdate?.wallet?.balance} USDC. LedgerTx: ${ledgerTx?.transactionId}`);

    return {
      settled: true,
      amount: settleAmount,
      currency: 'USDC',
      reference: lockedWithdrawalTx.reference,
      ledgerTx
    };
  }

  /**
   * Handles provider FAILED / EXPIRED / REVERSED outcomes.
   *
   * - In-flight withdrawal (reserved/processing): atomically moves it to failed/reversed and releases
   *   only its own reservation (once). Nothing was debited, so nothing is refunded.
   * - Already-completed withdrawal reported REVERSED: the payout came back, so the debited amount is
   *   credited back exactly once (atomic transition completed -> reversed + a refund history row).
   * - Already-completed withdrawal reported FAILED/EXPIRED: not a valid automatic transition; it is
   *   flagged for manual review and balances are left untouched.
   *
   * @param {Object} withdrawalTx
   * @param {string} [failureStatus='FAILED']
   * @param {string} [failureReason]
   * @returns {Promise<{ handled: boolean, released?: boolean, refunded?: boolean, needsReview?: boolean, status?: string }>}
   */
  async handleFailedOrReversedWithdrawal(withdrawalTx, failureStatus = 'FAILED', failureReason = '') {
    if (!withdrawalTx || !withdrawalTx._id) {
      throw new Error('Valid withdrawal transaction record is required');
    }

    const WithdrawalTransaction = require('../models/WithdrawalTransaction');
    const providerStatus = String(failureStatus || 'FAILED').toUpperCase();
    const cleanStatus = providerStatus === 'REVERSED' ? 'reversed' : 'failed';
    const amount = parseFloat(Number(withdrawalTx.amountUsdc).toFixed(6));
    const reason = failureReason || `Switch reported status ${providerStatus}`;
    const now = new Date();

    // A. In-flight -> failed/reversed (atomic; a duplicate event finds nothing to transition).
    const inFlight = await WithdrawalTransaction.findOneAndUpdate(
      { _id: withdrawalTx._id, status: { $in: ['draft', 'reserved', 'processing'] } },
      {
        $set: {
          status: cleanStatus,
          switchStatus: providerStatus,
          failureReason: reason,
          'reservation.releasedAt': now,
          'reservation.isReserved': false
        }
      },
      { new: false }
    );

    if (inFlight) {
      let released = false;
      if (inFlight.reservation?.isReserved) {
        const held = parseFloat((amount + Number(inFlight.networkFeeUsdc || 0)).toFixed(6));
        const res = await this.releaseWithdrawalReservation(inFlight.user, held);
        released = res.released;
      }
      await this.upsertWithdrawalLedgerRecord(inFlight, 'failed', { 'metadata.failureReason': reason });
      console.log(`[Ledger] Withdrawal ${inFlight.reference} ${cleanStatus}; reservation released: ${released}`);
      return { handled: true, released, status: cleanStatus };
    }

    const current = await WithdrawalTransaction.findById(withdrawalTx._id);
    if (!current) return { handled: false, reference: withdrawalTx.reference };

    // B. Completed -> reversed: credit back exactly once.
    if (current.status === 'completed' && providerStatus === 'REVERSED') {
      const reversed = await WithdrawalTransaction.findOneAndUpdate(
        { _id: current._id, status: 'completed' },
        {
          $set: {
            status: 'reversed',
            switchStatus: 'REVERSED',
            failureReason: reason,
            reversalDetails: { reversedAt: now, reason, refundedAmount: amount }
          }
        },
        { new: true }
      );
      if (!reversed) return { handled: false, alreadyHandled: true, reference: current.reference };

      await User.findByIdAndUpdate(current.user, {
        $inc: { 'wallet.balance': amount, balance: amount },
        $set: { 'wallet.lastUpdated': now, lastUpdated: now }
      });
      await this.roundUserBalances(current.user);

      await Transaction.create({
        transactionId: `TXN-REV-${String(current.reference).replace(/[^A-Za-z0-9-]/g, '').slice(0, 48)}`,
        user: current.user,
        type: 'refund',
        amount,
        netAmount: amount,
        currency: 'USDC',
        status: 'completed',
        reference: current.reference,
        description: `Returned to balance: withdrawal ${current.reference} was reversed by the payment provider`,
        metadata: { provider: 'switch', withdrawalTransactionId: current._id, reason },
        completedAt: now
      });

      console.log(`[Ledger] Credited back ${amount} USDC for reversed completed withdrawal ${current.reference}`);
      return { handled: true, refunded: true, status: 'reversed' };
    }

    // C. Completed -> FAILED/EXPIRED, or anything else: never auto-adjust; flag for review.
    if (current.status === 'completed') {
      await WithdrawalTransaction.updateOne(
        { _id: current._id },
        { $set: { 'metadata.needsReview': true, 'metadata.reviewReason': `Provider reported ${providerStatus} after completion. No automatic balance change.` } }
      );
      console.error(`[Ledger] REVIEW: completed withdrawal ${current.reference} reported ${providerStatus}. Not auto-adjusted.`);
      return { handled: false, needsReview: true, status: current.status };
    }

    return { handled: false, alreadyHandled: true, reference: current.reference };
  }

  /**
   * Calculate authoritative balance directly from completed ledger transactions.
   * 
   * @param {string|ObjectId} userId
   * @param {Object} [session] Optional mongoose session
   * @returns {Promise<{ calculatedBalance: number, totalCredits: number, totalDebits: number }>}
   */
  async calculateAuthoritativeBalance(userId, session = null) {
    const query = Transaction.find({
      user: userId,
      status: 'completed'
    });
    if (session) query.session(session);
    const completedTransactions = await query;

    let totalCredits = 0;
    let totalDebits = 0;

    for (const tx of completedTransactions) {
      const amt = parseFloat(tx.amount) || 0;
      const curr = (tx.currency || 'USDC').toUpperCase();
      if (curr !== 'USDC') continue;

      if (['deposit', 'earning', 'bonus', 'onramp', 'refund', 'transfer_in'].includes(tx.type)) {
        totalCredits += amt;
      } else if (['withdrawal', 'payment', 'escrow', 'verification', 'offramp', 'platform_fee', 'transfer_out', 'network_fee'].includes(tx.type)) {
        totalDebits += amt;
      }
    }

    const calculatedBalance = Math.max(0, Math.round((totalCredits - totalDebits) * 100) / 100);

    return {
      calculatedBalance,
      totalCredits: Math.round(totalCredits * 100) / 100,
      totalDebits: Math.round(totalDebits * 100) / 100
    };
  }

  /**
   * Reconcile and synchronize user's dual balance fields with the authoritative ledger.
   * Ensures wallet.balance and balance are identical and match completed transactions.
   * 
   * @param {string|ObjectId} userId
   * @returns {Promise<{ synced: boolean, previousBalance: number, newBalance: number, totalCredits: number, totalDebits: number }>}
   */
  async syncUserBalance(userId) {
    const { calculatedBalance, totalCredits, totalDebits } = await this.calculateAuthoritativeBalance(userId);
    const user = await User.findById(userId);
    if (!user) return { synced: false, error: 'User not found' };

    const rawPrev = user.wallet?.balance !== undefined && user.wallet?.balance !== null
      ? user.wallet.balance
      : (user.balance || 0);
    const previousBalance = Math.round((Number(rawPrev) || 0) * 100) / 100;

    await User.findByIdAndUpdate(userId, {
      $set: {
        'wallet.balance': calculatedBalance,
        'balance': calculatedBalance,
        'wallet.lastUpdated': new Date(),
        'lastUpdated': new Date()
      }
    });

    return {
      synced: true,
      previousBalance,
      newBalance: calculatedBalance,
      totalCredits,
      totalDebits
    };
  }

  /**
   * Atomically and idempotently credits a verified on-chain Solana USDC deposit.
   * Updates user.balance and user.wallet.balance in 100% lockstep.
   * Records completed Transaction entry in the authoritative ledger.
   * 
   * @param {Object} solanaDeposit SolanaDeposit document or object with _id
   * @returns {Promise<{ credited: boolean, alreadyCredited?: boolean, amount?: number, ledgerTx?: Object }>}
   */
  async creditSolanaDeposit(solanaDeposit) {
    if (!solanaDeposit || !solanaDeposit._id) {
      throw new Error('Valid Solana deposit record is required for ledger crediting');
    }

    const SolanaDeposit = require('../models/SolanaDeposit');

    // 1. Atomic query-level check to guarantee exactly-once crediting
    const lockedDeposit = await SolanaDeposit.findOneAndUpdate(
      {
        _id: solanaDeposit._id,
        isCredited: false,
        // Arrivals matched to a payout or a top-up are never credited as deposits.
        status: { $nin: ['internal', 'onramp', 'failed'] }
      },
      {
        $set: {
          isCredited: true,
          creditedAt: new Date(),
          status: 'credited'
        }
      },
      { new: true }
    );

    if (!lockedDeposit) {
      console.log(`[Ledger] Solana deposit ${solanaDeposit.signature || solanaDeposit._id} is already credited. Preventing duplicate credit.`);
      return {
        credited: false,
        alreadyCredited: true,
        signature: solanaDeposit.signature
      };
    }

    const creditAmount = Number(lockedDeposit.amountUsdc);
    if (!creditAmount || creditAmount <= 0) {
      throw new Error(`Invalid Solana deposit credit amount: ${creditAmount}`);
    }

    // 2. Create authoritative completed transaction in the ledger
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = crypto.randomBytes(3).toString('hex').toUpperCase();
    const transactionId = `TXN-SOL-${timestamp}-${random}`;

    const ledgerTx = await Transaction.create({
      transactionId,
      user: lockedDeposit.user,
      type: 'deposit',
      amount: creditAmount,
      netAmount: creditAmount,
      currency: 'USDC',
      status: 'completed',
      reference: lockedDeposit.signature,
      paymentMethod: 'solana_direct',
      blockchainNetwork: 'SOLANA',
      fromAddress: lockedDeposit.fromAddress,
      toAddress: lockedDeposit.toAddress,
      transactionHash: lockedDeposit.signature,
      confirmations: 32,
      description: `Direct Solana USDC Deposit: ${creditAmount} USDC`,
      metadata: {
        depositType: 'solana_direct',
        signature: lockedDeposit.signature,
        mint: lockedDeposit.mint,
        slot: lockedDeposit.slot,
        network: lockedDeposit.network
      },
      completedAt: new Date()
    });

    // 3. Atomically update user balance: keep BOTH wallet.balance and user.balance in 100% lockstep
    const userUpdate = await User.findByIdAndUpdate(
      lockedDeposit.user,
      {
        $inc: {
          'wallet.balance': creditAmount,
          'balance': creditAmount
        },
        $set: {
          'wallet.lastUpdated': new Date(),
          'lastUpdated': new Date()
        }
      },
      { new: true }
    );

    // Update SolanaDeposit with ledger transaction ID
    await SolanaDeposit.findByIdAndUpdate(lockedDeposit._id, {
      $set: { ledgerTransactionId: transactionId }
    });

    console.log(`[Ledger] Successfully credited ${creditAmount} USDC from Solana tx ${lockedDeposit.signature} to user ${lockedDeposit.user}. New balance: ${userUpdate?.wallet?.balance || userUpdate?.balance} USDC. LedgerTx: ${transactionId}`);

    return {
      credited: true,
      amount: creditAmount,
      currency: 'USDC',
      signature: lockedDeposit.signature,
      ledgerTx
    };
  }

  /**
   * Executes an atomic internal wallet-to-wallet transfer between users.
   * Guarantees:
   * 1. Idempotency via unique idempotencyKey / reference
   * 2. Sender available balance check ($gte: balance - pendingWithdrawal >= amount)
   * 3. Atomic dual-balance debit for sender
   * 4. Atomic dual-balance credit for recipient
   * 5. Immutable auditable Transaction ledger records for both parties
   * 6. Safe rollback if recipient update fails
   *
   * @param {Object} params
   * @param {string|ObjectId} params.senderId - Sender user ID
   * @param {string|ObjectId} params.recipientId - Recipient user ID
   * @param {number} params.amount - Transfer amount in USDC
   * @param {string} [params.note] - Optional memo
   * @param {string} [params.idempotencyKey] - Unique idempotency key
   * @returns {Promise<{ success: boolean, amount: number, reference: string, senderTx: Object, recipientTx: Object, senderBalance: number, recipientBalance: number }>}
   */
  async transferBetweenWallets({ senderId, recipientId, amount, note = '', idempotencyKey = null }) {
    const numAmount = parseFloat(Number(amount).toFixed(6));
    if (isNaN(numAmount) || numAmount <= 0) {
      const err = new Error('Transfer amount must be a positive number greater than 0');
      err.status = 400;
      err.statusCode = 400;
      err.isOperational = true;
      throw err;
    }

    if (String(senderId) === String(recipientId)) {
      const err = new Error('Cannot transfer funds to yourself');
      err.status = 400;
      err.statusCode = 400;
      err.isOperational = true;
      throw err;
    }

    const resolvedReference = (idempotencyKey && String(idempotencyKey).trim()) || crypto.randomUUID();

    // 1. Idempotency check: If this exact transfer was already completed, return existing result
    const existingSenderTx = await Transaction.findOne({
      user: senderId,
      type: 'transfer_out',
      reference: resolvedReference,
      status: 'completed'
    });

    if (existingSenderTx) {
      const existingRecipientTx = await Transaction.findOne({
        user: recipientId,
        type: 'transfer_in',
        reference: resolvedReference,
        status: 'completed'
      });

      const sender = await User.findById(senderId);
      const recipient = await User.findById(recipientId);

      return {
        success: true,
        alreadyProcessed: true,
        reference: resolvedReference,
        amount: numAmount,
        senderTx: existingSenderTx,
        recipientTx: existingRecipientTx,
        senderBalance: sender?.wallet?.balance !== undefined ? sender.wallet.balance : sender?.balance,
        recipientBalance: recipient?.wallet?.balance !== undefined ? recipient.wallet.balance : recipient?.balance
      };
    }

    const recipient = await User.findById(recipientId);
    if (!recipient) {
      const err = new Error('Recipient user not found');
      err.status = 404;
      err.statusCode = 404;
      err.isOperational = true;
      throw err;
    }

    const sender = await User.findById(senderId);
    if (!sender) {
      const err = new Error('Sender user not found');
      err.status = 404;
      err.statusCode = 404;
      err.isOperational = true;
      throw err;
    }

    // 2. Atomic debit of sender available balance
    const senderUpdate = await User.findOneAndUpdate(
      {
        _id: senderId,
        $expr: {
          $gte: [
            {
              $subtract: [
                { $ifNull: ['$wallet.balance', '$balance'] },
                { $ifNull: ['$wallet.pendingWithdrawal', 0] }
              ]
            },
            numAmount
          ]
        }
      },
      {
        $inc: {
          'wallet.balance': -numAmount,
          'balance': -numAmount
        },
        $set: {
          'wallet.lastUpdated': new Date(),
          'lastUpdated': new Date()
        }
      },
      { new: true }
    );

    if (!senderUpdate) {
      const curBal = sender.wallet?.balance !== undefined ? sender.wallet.balance : (sender.balance || 0);
      const curPending = sender.wallet?.pendingWithdrawal || sender.pendingWithdrawal || 0;
      const available = Math.max(0, curBal - curPending);
      const err = new Error(`Insufficient available balance. Required: ${numAmount} USDC, Available: ${available} USDC`);
      err.status = 400;
      err.statusCode = 400;
      err.isOperational = true;
      throw err;
    }

    // 3. Atomic credit of recipient balance
    let recipientUpdate = null;
    try {
      recipientUpdate = await User.findByIdAndUpdate(
        recipientId,
        {
          $inc: {
            'wallet.balance': numAmount,
            'balance': numAmount
          },
          $set: {
            'wallet.lastUpdated': new Date(),
            'lastUpdated': new Date()
          }
        },
        { new: true }
      );
    } catch (creditErr) {
      // Safe rollback of sender debit if recipient update fails
      await User.findByIdAndUpdate(senderId, {
        $inc: {
          'wallet.balance': numAmount,
          'balance': numAmount
        }
      });
      throw creditErr;
    }

    if (!recipientUpdate) {
      // Safe rollback of sender debit if recipient record unexpectedly disappeared
      await User.findByIdAndUpdate(senderId, {
        $inc: {
          'wallet.balance': numAmount,
          'balance': numAmount
        }
      });
      const err = new Error('Failed to credit recipient user');
      err.status = 500;
      throw err;
    }

    // 4. Generate unique transaction IDs
    const timestamp = Date.now().toString(36).toUpperCase();
    const random1 = crypto.randomBytes(3).toString('hex').toUpperCase();
    const random2 = crypto.randomBytes(3).toString('hex').toUpperCase();
    const senderTxId = `TXN-TRF-OUT-${timestamp}-${random1}`;
    const recipientTxId = `TXN-TRF-IN-${timestamp}-${random2}`;

    const cleanNote = String(note || '').trim();
    const senderName = sender.name || `${sender.firstName || ''} ${sender.lastName || ''}`.trim() || sender.email;
    const recipientName = recipient.name || `${recipient.firstName || ''} ${recipient.lastName || ''}`.trim() || recipient.email;

    // 5. Create immutable ledger records with automatic rollback if record creation fails
    let senderTx, recipientTx;
    try {
      senderTx = await Transaction.create({
        transactionId: senderTxId,
        user: senderId,
        type: 'transfer_out',
        amount: numAmount,
        netAmount: numAmount,
        currency: 'USDC',
        status: 'completed',
        reference: resolvedReference,
        paymentMethod: 'internal_transfer',
        toAddress: recipient.email || recipient._id.toString(),
        description: cleanNote ? `Transfer to ${recipientName}: ${cleanNote}` : `Transfer to ${recipientName}`,
        metadata: {
          counterpartyId: recipientId,
          counterpartyEmail: recipient.email,
          counterpartyName: recipientName,
          note: cleanNote,
          idempotencyKey: resolvedReference
        },
        completedAt: new Date()
      });

      recipientTx = await Transaction.create({
        transactionId: recipientTxId,
        user: recipientId,
        type: 'transfer_in',
        amount: numAmount,
        netAmount: numAmount,
        currency: 'USDC',
        status: 'completed',
        reference: resolvedReference,
        paymentMethod: 'internal_transfer',
        fromAddress: sender.email || sender._id.toString(),
        description: cleanNote ? `Transfer from ${senderName}: ${cleanNote}` : `Transfer from ${senderName}`,
        metadata: {
          counterpartyId: senderId,
          counterpartyEmail: sender.email,
          counterpartyName: senderName,
          note: cleanNote,
          idempotencyKey: resolvedReference
        },
        completedAt: new Date()
      });
    } catch (recordErr) {
      console.error(`[Ledger] Error creating transaction records for transfer ${resolvedReference}. Rolling back balances:`, recordErr.message);
      await User.findByIdAndUpdate(senderId, {
        $inc: { 'wallet.balance': numAmount, 'balance': numAmount }
      });
      await User.findByIdAndUpdate(recipientId, {
        $inc: { 'wallet.balance': -numAmount, 'balance': -numAmount }
      });
      throw recordErr;
    }

    // Clean float noise atomically (no read-then-$set, which could overwrite a concurrent update).
    await Promise.all([this.roundUserBalances(senderId), this.roundUserBalances(recipientId)]);
    const [senderAfter, recipientAfter] = await Promise.all([
      User.findById(senderId).select('wallet.balance balance'),
      User.findById(recipientId).select('wallet.balance balance')
    ]);
    const cleanSenderBal = senderAfter?.wallet?.balance ?? senderAfter?.balance ?? 0;
    const cleanRecipientBal = recipientAfter?.wallet?.balance ?? recipientAfter?.balance ?? 0;

    console.log(`[Ledger] Successfully executed internal transfer of ${numAmount} USDC from ${senderId} to ${recipientId}. Ref: ${resolvedReference}`);

    return {
      success: true,
      amount: numAmount,
      reference: resolvedReference,
      senderTx,
      recipientTx,
      senderBalance: cleanSenderBal,
      recipientBalance: cleanRecipientBal
    };
  }
}

module.exports = new LedgerService();
