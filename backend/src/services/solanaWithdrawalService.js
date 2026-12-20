const crypto = require('crypto');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const ledgerService = require('./ledgerService');
const switchService = require('./switchService');
const solanaDepositService = require('./solanaDepositService');

const IN_FLIGHT = ['pending', 'processing'];
const round6 = (n) => Math.round(Number(n) * 1e6) / 1e6;
/** What a withdrawal holds and finally costs: the amount sent plus the network fee Switch charges for it. */
const heldFor = (tx) => round6(Number(tx.amount) + (Number(tx.metadata?.networkFee) || 0));
const REVIEW_AFTER_MS = 24 * 60 * 60 * 1000;

function opError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  err.statusCode = status;
  err.isOperational = true;
  return err;
}

/**
 * Direct Solana USDC withdrawals from a user's Switch wallet.
 *
 * Lifecycle (ledger Transaction, type 'withdrawal', metadata.provider 'switch_wallet'):
 *   pending     – idempotency claim created, balance reserved (wallet.pendingWithdrawal), not yet sent
 *   processing  – transfer submitted to Switch; funds stay reserved (not spendable, not yet debited)
 *   completed   – the transfer is FINALIZED on Solana and verified (USDC to the destination, amount);
 *                 only now is wallet.balance debited and the reservation cleared
 *   failed      – Switch definitively rejected it, or the on-chain transaction failed; reservation released
 *
 * Anything ambiguous (timeout, provider 5xx, no transaction hash, on-chain details that don't match)
 * stays reserved and is flagged metadata.needsReview — it is never auto-released or auto-debited.
 */
class SolanaWithdrawalService {
  transactionIdFor(userId, key) {
    const digest = crypto.createHash('sha256').update(`${userId}:${key}`).digest('hex').slice(0, 24).toUpperCase();
    return `TXN-SOL-WTH-${digest}`;
  }

  resolveKey(userId, amount, address, idempotencyKey) {
    if (idempotencyKey && String(idempotencyKey).trim()) return String(idempotencyKey).trim().slice(0, 128);
    // Fallback for clients that send no key: same user/amount/address within a 3-minute window is treated
    // as a repeat (same rule the bank withdrawal endpoint already uses).
    return crypto.createHash('sha256').update(`${userId}-${amount}-${address}-${Math.floor(Date.now() / (3 * 60 * 1000))}`).digest('hex');
  }

  /** Extracts the on-chain signature/explorer link using only field names already used in this codebase. */
  extractHash(result) {
    const r = result || {};
    return {
      hash: r.transaction_hash || r.data?.transaction_hash || r.hash || r.signature || r.txHash || null,
      explorerUrl: r.explorer_url || r.data?.explorer_url || null
    };
  }

  async submit({ userId, amount, solanaAddress, idempotencyKey, switchWallet }) {
    if (!switchWallet?.switchWalletId) {
      // Previously the ledger was debited even when no Switch wallet existed to send from.
      throw opError('Solana withdrawals are not available for this account yet because its Switch wallet is not set up. Nothing was deducted.', 400);
    }

    const key = this.resolveKey(userId, amount, solanaAddress, idempotencyKey);
    const transactionId = this.transactionIdFor(userId, key);

    const existing = await Transaction.findOne({ transactionId, user: userId });
    if (existing) return { tx: existing, existing: true };

    // The sender pays the network fee: quoted live from Switch, reserved with the amount, charged at the end.
    const networkFee = round6(await switchService.getNetworkTransferFee({ walletId: switchWallet.switchWalletId, amount, asset: 'solana:usdc' }));
    const held = round6(Number(amount) + networkFee);
    await ledgerService.reserveWithdrawalBalance(userId, held);

    let tx;
    try {
      tx = await Transaction.create({
        transactionId,
        user: userId,
        type: 'withdrawal',
        amount,
        netAmount: amount,
        currency: 'USDC',
        status: 'pending',
        reference: crypto.randomUUID(),
        paymentMethod: 'crypto',
        description: `Direct Solana USDC Withdrawal to ${solanaAddress.slice(0, 4)}...${solanaAddress.slice(-4)}`,
        blockchainNetwork: 'SOLANA',
        toAddress: solanaAddress,
        metadata: {
          provider: 'switch_wallet',
          destinationAddress: solanaAddress,
          network: 'SOLANA',
          token: 'USDC',
          idempotencyKey: key,
          reservationHeld: true,
          networkFee
        }
      });
    } catch (err) {
      await ledgerService.releaseWithdrawalReservation(userId, held);
      if (err && err.code === 11000) {
        const winner = await Transaction.findOne({ transactionId, user: userId });
        if (winner) return { tx: winner, existing: true };
      }
      throw err;
    }

    let transferResult;
    try {
      transferResult = await switchService.transferFunds({
        walletId: switchWallet.switchWalletId,
        asset: 'solana:usdc',
        recipient: solanaAddress,
        amount
      });
    } catch (transferErr) {
      const status = Number(transferErr.status || transferErr.statusCode);
      const definiteRejection = status >= 400 && status < 500;

      if (definiteRejection) {
        await Transaction.updateOne(
          { _id: tx._id, status: { $in: IN_FLIGHT } },
          { $set: { status: 'failed', failedAt: new Date(), 'metadata.reservationHeld': false, 'metadata.failureReason': transferErr.message } }
        );
        await ledgerService.releaseWithdrawalReservation(userId, held);
        let clientMessage = transferErr.message || 'On-chain transfer failed';
        if (clientMessage.includes('On-chain execution error')) {
          clientMessage = 'On-chain Solana transfer failed. Ensure the recipient Solana wallet is initialized with an active USDC token account and try again.';
        }
        throw opError(`${clientMessage} Nothing was deducted.`, 400);
      }

      // Timeout / network / provider 5xx: the transfer may or may not have been sent. Keep the funds
      // reserved and flag for review instead of releasing them (releasing could allow a double spend).
      tx = await Transaction.findByIdAndUpdate(
        tx._id,
        { $set: { status: 'processing', 'metadata.needsReview': true, 'metadata.reviewReason': `Transfer outcome unknown: ${transferErr.message}`, 'metadata.submittedAt': new Date() } },
        { new: true }
      );
      return { tx, outcomeUnknown: true };
    }

    const { hash, explorerUrl } = this.extractHash(transferResult);
    const set = {
      status: 'processing',
      'metadata.submittedAt': new Date(),
      'metadata.transactionHash': hash,
      'metadata.explorerUrl': explorerUrl
    };
    if (hash) set.transactionHash = hash;
    if (!hash) {
      set['metadata.needsReview'] = true;
      set['metadata.reviewReason'] = 'Switch accepted the transfer but returned no transaction hash, so network confirmation cannot be checked automatically.';
    }
    tx = await Transaction.findByIdAndUpdate(tx._id, { $set: set }, { new: true });

    // Usually not finalized yet; the status endpoint and the background monitor check again later.
    try {
      tx = (await this.confirm(tx)).tx;
    } catch (confirmErr) {
      console.warn(`[SolanaWithdrawal] Initial confirmation check failed for ${tx.reference}: ${confirmErr.message}`);
    }
    return { tx };
  }

  /**
   * Checks the network and settles or fails an in-flight withdrawal. Safe to call repeatedly and
   * concurrently: every state change is an atomic transition from an in-flight status.
   */
  async confirm(txOrId) {
    // Always re-read: callers may pass an id or a stale document.
    const id = txOrId && txOrId.transactionId !== undefined ? txOrId._id : txOrId;
    let tx = await Transaction.findById(id);
    if (!tx || tx.type !== 'withdrawal' || tx.metadata?.provider !== 'switch_wallet') return { tx, state: 'not_applicable' };
    if (!IN_FLIGHT.includes(tx.status)) return { tx, state: tx.status };

    const hash = tx.metadata?.transactionHash || tx.transactionHash;
    if (!hash) return { tx, state: 'awaiting_hash' };

    const statusRes = await solanaDepositService._callRpc('getSignatureStatuses', [[hash], { searchTransactionHistory: true }]);
    const st = statusRes?.value?.[0] || null;

    if (!st) {
      const submittedAt = new Date(tx.metadata?.submittedAt || tx.createdAt).getTime();
      if (Date.now() - submittedAt > REVIEW_AFTER_MS && !tx.metadata?.needsReview) {
        tx = await Transaction.findByIdAndUpdate(tx._id, { $set: { 'metadata.needsReview': true, 'metadata.reviewReason': 'Transaction not found on the network 24h after submission.' } }, { new: true });
      }
      return { tx, state: 'not_found_yet' };
    }

    if (st.err) {
      const failed = await Transaction.findOneAndUpdate(
        { _id: tx._id, status: { $in: IN_FLIGHT } },
        { $set: { status: 'failed', failedAt: new Date(), 'metadata.reservationHeld': false, 'metadata.failureReason': `On-chain transaction failed: ${JSON.stringify(st.err)}` } },
        { new: true }
      );
      if (failed) {
        await ledgerService.releaseWithdrawalReservation(failed.user, heldFor(failed));
        return { tx: failed, state: 'failed' };
      }
      return { tx: await Transaction.findById(tx._id), state: 'already_handled' };
    }

    if (st.confirmationStatus !== 'finalized') return { tx, state: st.confirmationStatus || 'submitted' };

    // Finalized and successful: verify it really moved this amount of USDC to the destination.
    let verified;
    try {
      verified = await solanaDepositService.verifyTransactionOnChain(hash, tx.metadata?.destinationAddress || tx.toAddress);
    } catch (verifyErr) {
      tx = await Transaction.findByIdAndUpdate(tx._id, { $set: { 'metadata.needsReview': true, 'metadata.reviewReason': `Finalized, but transfer details could not be verified: ${verifyErr.message}` } }, { new: true });
      return { tx, state: 'needs_review' };
    }
    if (!(Number(verified.amountUsdc) + 1e-6 >= Number(tx.amount))) {
      tx = await Transaction.findByIdAndUpdate(tx._id, { $set: { 'metadata.needsReview': true, 'metadata.reviewReason': `Finalized transfer amount ${verified.amountUsdc} USDC is less than the withdrawal amount ${tx.amount} USDC.` } }, { new: true });
      return { tx, state: 'needs_review' };
    }

    const now = new Date();
    const settled = await Transaction.findOneAndUpdate(
      { _id: tx._id, status: { $in: IN_FLIGHT } },
      { $set: { status: 'completed', completedAt: now, 'metadata.networkConfirmedAt': now, 'metadata.confirmedSlot': verified.slot, 'metadata.reservationHeld': false } },
      { new: true }
    );
    if (!settled) return { tx: await Transaction.findById(tx._id), state: 'already_handled' };

    // The amount sent plus the network fee Switch took from the wallet for it.
    const amount = heldFor(settled);
    // Debit the balance and release this withdrawal's own reservation in one atomic update.
    const debited = await User.findOneAndUpdate(
      { _id: settled.user, $expr: { $gte: [{ $ifNull: ['$wallet.pendingWithdrawal', 0] }, amount] } },
      {
        $inc: { 'wallet.balance': -amount, balance: -amount, 'wallet.pendingWithdrawal': -amount, pendingWithdrawal: -amount },
        $set: { 'wallet.lastUpdated': now, lastUpdated: now }
      },
      { new: true }
    );
    if (!debited) {
      // Reservation already gone (inconsistent state): the money has left on-chain, so debit the balance,
      // but leave pendingWithdrawal untouched and flag it.
      await User.findByIdAndUpdate(settled.user, { $inc: { 'wallet.balance': -amount, balance: -amount }, $set: { 'wallet.lastUpdated': now, lastUpdated: now } });
      await Transaction.updateOne({ _id: settled._id }, { $set: { 'metadata.needsReview': true, 'metadata.reviewReason': 'Settled on-chain but its reservation was missing; reservation not adjusted.' } });
      console.error(`[SolanaWithdrawal] RESERVATION ANOMALY settling ${settled.reference} for user ${settled.user}`);
    }
    const networkFee = Number(settled.metadata?.networkFee) || 0;
    if (networkFee > 0) {
      await Transaction.updateOne(
        { transactionId: `${settled.transactionId}-NF` },
        { $setOnInsert: {
          transactionId: `${settled.transactionId}-NF`, user: settled.user, type: 'network_fee', amount: networkFee, currency: 'USDC',
          status: 'completed', reference: `${settled.reference}-NF`, description: 'Network fee for Solana withdrawal', completedAt: now
        } },
        { upsert: true }
      );
    }
    await ledgerService.roundUserBalances(settled.user);
    return { tx: settled, state: 'completed' };
  }

  async confirmPending({ olderThanMs = 30 * 1000, limit = 50 } = {}) {
    const candidates = await Transaction.find({
      type: 'withdrawal',
      'metadata.provider': 'switch_wallet',
      status: { $in: IN_FLIGHT },
      createdAt: { $lt: new Date(Date.now() - olderThanMs) }
    }).sort({ createdAt: 1 }).limit(limit);
    const results = [];
    for (const tx of candidates) {
      try {
        results.push((await this.confirm(tx)).state);
      } catch (err) {
        console.warn(`[SolanaWithdrawal] confirm failed for ${tx.reference}: ${err.message}`);
      }
    }
    return results;
  }

  start(intervalMs = 2 * 60 * 1000) {
    if (this.interval) return;
    this.interval = setInterval(() => {
      this.confirmPending().catch((err) => console.warn('[SolanaWithdrawal] monitor error:', err.message));
    }, intervalMs);
    if (this.interval.unref) this.interval.unref();
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  toPublic(tx) {
    if (!tx) return null;
    return {
      reference: tx.reference,
      transactionId: tx.transactionId,
      amount: tx.amount,
      currency: 'USDC',
      toAddress: tx.metadata?.destinationAddress || tx.toAddress,
      status: tx.status,
      networkConfirmed: Boolean(tx.metadata?.networkConfirmedAt),
      transactionHash: tx.metadata?.transactionHash || tx.transactionHash || null,
      explorerUrl: tx.metadata?.explorerUrl || null,
      needsReview: Boolean(tx.metadata?.needsReview),
      failureReason: tx.metadata?.failureReason || null,
      createdAt: tx.createdAt
    };
  }
}

module.exports = new SolanaWithdrawalService();
