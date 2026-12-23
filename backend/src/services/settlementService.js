const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const Settlement = require('../models/Settlement');
const SwitchWallet = require('../models/SwitchWallet');
const User = require('../models/User');
const switchService = require('./switchService');

const ASSET = 'solana:usdc';
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_ATTEMPTS = 8;
const LOCK_MS = 3 * 60 * 1000;

const round6Down = (n) => Math.floor(Number(n) * 1e6) / 1e6;
const round6Up = (n) => Math.ceil(Number(n) * 1e6 - 1e-9) / 1e6;
const backoffMs = (attempts) => Math.min(6 * 60 * 60 * 1000, 2 * 60 * 1000 * 2 ** Math.max(0, attempts - 1));

/** Switch answered with a 4xx: it refused the request, so nothing was sent and it is safe to try again later. */
function isDefiniteRejection(err) {
  const status = Number(err?.status || err?.statusCode);
  return status >= 400 && status < 500;
}

/** Exactly what Switch answered, to report a failure to them (no keys or secrets in here). */
function errorDetail(err, { walletId, recipient, amount }) {
  return {
    at: new Date(),
    endpoint: err.endpoint || '/wallet/transfer',
    request: { wallet_id: walletId, asset: ASSET, recipient, amount },
    httpStatus: Number(err.status || err.statusCode) || null,
    response: err.data ?? null,
    requestId: err.requestId || null
  };
}

function extractHash(result) {
  const r = result || {};
  return r.transaction_hash || r.data?.transaction_hash || r.hash || r.signature || r.txHash || null;
}

/**
 * The one MyArteLab wallet: every profit (10% of bookings, verification fees, provider developer fees)
 * goes here. It is never used as anyone's deposit address.
 */
function feeWallet() {
  const raw = String(process.env.FEE_COLLECTION_WALLET || '').trim();
  return SOLANA_ADDRESS.test(raw) ? raw : null;
}

function opError(message, status = 400) {
  const err = new Error(message);
  err.statusCode = status;
  err.status = status;
  err.isOperational = true;
  return err;
}

class SettlementService {
  constructor() {
    this.timer = null;
  }

  /**
   * Records the on-chain settlement owed for a release. Call inside the release transaction so the
   * ledger move and the settlement record commit (or abort) together.
   */
  async record({ kind, ref, client, creator, amount, creatorAmount, platformFee, networkFee = 0, earningTx }, session) {
    const doc = {
      creatorCredited: false,
      ...(earningTx ? { earningTx } : {}),
      key: `${kind}:${ref}`,
      kind,
      ref,
      client,
      creator,
      amount: Number(amount),
      creatorAmount: round6Down(creatorAmount),
      platformFee: round6Down(platformFee),
      networkFee: Number(networkFee) || 0
    };
    await Settlement.create([doc], session ? { session } : undefined);
    return doc.key;
  }

  /**
   * The network fee the payer pays for the on-chain transfers a payment will need, quoted live from
   * Switch for the payer's own wallet. `transfers` are the amounts that will be sent (e.g. the creator's
   * share and the MyArteLab fee). Throws (503) when Switch cannot quote: nothing is charged on a guess.
   */
  async quoteNetworkFee(userId, transfers) {
    const amounts = transfers.map(Number).filter((a) => a > 0);
    if (amounts.length === 0) return 0;
    if (this.fixedNetworkFeeForTests !== undefined) return round6Up(this.fixedNetworkFeeForTests * amounts.length);
    const wallet = await this.walletOf(userId);
    if (!wallet?.switchWalletId) throw opError('Add funds to your wallet first.');
    let total = 0;
    for (const amount of amounts) {
      total += await switchService.getNetworkTransferFee({ walletId: wallet.switchWalletId, amount, asset: ASSET });
    }
    return round6Up(total);
  }

  /** The payer's confirmed live wallet (falls back to the stored one if Switch can't be asked right now). */
  async walletOf(userId) {
    try {
      return await switchService.liveWalletRecord(userId);
    } catch {
      return SwitchWallet.findOne({ user: userId }).lean();
    }
  }

  /** Runs a settlement soon, outside the request (the release response does not wait for the chain). */
  kick(key) {
    if (process.env.NODE_ENV === 'test') return;
    setImmediate(() => {
      this.process(key).catch((err) => console.error(`[Settlement] ${key} failed to run:`, err.message));
    });
  }

  /** USDC this person's wallet still owes to settlements (released or charged, not yet sent on-chain). */
  async owedFrom(userId) {
    const rows = await Settlement.find({ client: userId, status: { $ne: 'completed' } }).select('creatorAmount platformFee networkFee creatorTransfer feeTransfer').lean();
    return rows.reduce((sum, r) => sum
      + (r.creatorTransfer?.sentAt ? 0 : r.creatorAmount || 0)
      + (r.feeTransfer?.sentAt || r.feeTransfer?.skippedReason ? 0 : r.platformFee || 0)
      + (r.networkFee || 0), 0);
  }

  /**
   * USDC in this user's own wallet that is already promised elsewhere: escrow held, withdrawals in flight,
   * and settlements not yet sent. A withdrawal may only spend what is left after this.
   */
  async heldOnChain(userId) {
    const user = await User.findById(userId).select('wallet').lean();
    return (Math.max(0, Number(user?.wallet?.pendingBalance) || 0))
      + (Math.max(0, Number(user?.wallet?.pendingWithdrawal) || 0))
      + (await this.owedFrom(userId));
  }

  /**
   * Escrow and fees must be backed by real USDC in the payer's own wallet, not just by a balance in our
   * records. Checks the live on-chain balance covers what is already committed (escrow held, withdrawals in
   * flight, settlements not yet sent) plus this new amount. Refuses when the provider can't be reached.
   */
  async assertBacked(userId, amount) {
    if (this.skipBackingCheck) return;
    const wallet = await this.walletOf(userId);
    if (!wallet?.switchWalletId) throw opError('Add funds to your wallet first.');
    const user = await User.findById(userId).select('wallet pendingBalance').lean();
    let live;
    try {
      live = await switchService.getWalletBalance(wallet.switchWalletId);
    } catch {
      live = null;
    }
    if (!live || live.isLive === false || typeof live.balance !== 'number') {
      throw opError("Couldn't check your wallet right now. Try again in a minute.", 503);
    }
    const breakdown = Array.isArray(live.breakdown) ? live.breakdown : [];
    const usdc = breakdown.find((b) => b.id === 'solana:usdc');
    const onChain = usdc ? Number(usdc.balance) || 0 : Number(live.balance) || 0;
    const committed = (Number(user?.wallet?.pendingBalance) || 0) + (Number(user?.wallet?.pendingWithdrawal) || 0) + (await this.owedFrom(userId));
    const available = round6Down(onChain - committed);
    if (available + 1e-6 < Number(amount)) {
      throw opError(this.notEnoughMessage(available));
    }
  }

  /** Short, plain message when the wallet can't cover a payment. */
  notEnoughMessage(available) {
    return Number(available) >= 0.01 ? 'Not enough USDC in your wallet. Add funds to continue.' : 'Your wallet is empty. Add funds to continue.';
  }

  async claim(key) {
    const now = new Date();
    return Settlement.findOneAndUpdate(
      {
        key,
        status: { $in: ['pending', 'failed', 'creator_sent'] },
        nextAttemptAt: { $lte: now },
        $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }]
      },
      { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) }, $inc: { attempts: 1 } },
      { new: true }
    );
  }

  async flag(s, message) {
    console.error(`[Settlement] ${s.key} needs review: ${message}`);
    await Settlement.updateOne({ _id: s._id }, { $set: { status: 'needs_review', lastError: message, lockedUntil: null } });
  }

  async retryLater(s, status, message, detail) {
    if (detail) {
      console.error(`[Settlement] ${s.key} refused by Switch:`, JSON.stringify(detail));
      await Settlement.updateOne({ _id: s._id }, { $set: { lastErrorDetail: detail } });
    }
    if (s.attempts >= MAX_ATTEMPTS) return this.flag(s, `Gave up after ${s.attempts} attempts: ${message}`);
    await Settlement.updateOne(
      { _id: s._id },
      { $set: { status, lastError: message, lockedUntil: null, nextAttemptAt: new Date(Date.now() + backoffMs(s.attempts)) } }
    );
  }

  /**
   * Sends one transfer. Returns { ok } when Switch accepted it, { retry } when Switch refused it (nothing
   * moved), and { unknown } when we cannot tell whether it moved (never resent automatically).
   */
  async send({ walletId, recipient, amount }) {
    try {
      const result = await switchService.transferFunds({ walletId, asset: ASSET, recipient, amount });
      return { ok: true, result, hash: extractHash(result) };
    } catch (err) {
      if (isDefiniteRejection(err)) return { retry: true, message: err.message, detail: errorDetail(err, { walletId, recipient, amount }) };
      return { unknown: true, message: err.message || 'No answer from Switch' };
    }
  }

  async process(key) {
    const s = await this.claim(key);
    if (!s) return null;

    // Mark the claim as processing so a crash mid-transfer is visible (and never blindly resent).
    await Settlement.updateOne({ _id: s._id }, { $set: { status: 'processing' } });

    const clientWallet = await this.walletOf(s.client);
    if (!clientWallet?.switchWalletId) return this.flag(s, 'Client has no Switch wallet to pay from');

    // 1. Creator's share (fee-only charges such as verification have none)
    if (!(s.creatorAmount > 0) && !s.creatorTransfer?.sentAt) {
      s.creatorTransfer = { amount: 0, skippedReason: 'No creator share', sentAt: new Date() };
      await Settlement.updateOne({ _id: s._id }, { $set: { creatorTransfer: s.creatorTransfer } });
    }
    if (!s.creatorTransfer?.sentAt) {
      let creatorAddress;
      try {
        const creator = await User.findById(s.creator).select('firstName lastName name').lean();
        const w = await switchService.getOrCreateUserWallet(s.creator, creator?.name || '');
        creatorAddress = w?.solanaAddress;
      } catch (err) {
        return this.retryLater(s, 'failed', `Creator wallet unavailable: ${err.message}`);
      }
      if (!creatorAddress || !SOLANA_ADDRESS.test(creatorAddress) || creatorAddress === feeWallet()) {
        return this.flag(s, 'Creator has no valid Switch Solana address');
      }
      if (creatorAddress === clientWallet.solanaAddress) return this.flag(s, 'Client and creator share a wallet');

      const sent = await this.send({ walletId: clientWallet.switchWalletId, recipient: creatorAddress, amount: s.creatorAmount });
      if (sent.retry) return this.retryLater(s, 'failed', `Creator transfer refused: ${sent.message}`, sent.detail);
      if (sent.unknown) {
        await Settlement.updateOne({ _id: s._id }, { $set: { 'creatorTransfer.recipient': creatorAddress, 'creatorTransfer.amount': s.creatorAmount } });
        return this.flag(s, `Creator transfer outcome unknown, check Switch before doing anything: ${sent.message}`);
      }
      s.creatorTransfer = { amount: s.creatorAmount, recipient: creatorAddress, hash: sent.hash, result: sent.result, sentAt: new Date() };
      await Settlement.updateOne({ _id: s._id }, { $set: { creatorTransfer: s.creatorTransfer, status: 'creator_sent', lastError: null } });
      console.log(`[Settlement] ${s.key}: ${s.creatorAmount} USDC sent to creator (${sent.hash || 'no hash yet'})`);
    }
    // The money has left the client's wallet for the creator: now (and only now) it is theirs to spend.
    if (s.creatorTransfer?.sentAt) await this.creditCreator(s);

    // 2. Platform's share
    if (!s.feeTransfer?.sentAt && !s.feeTransfer?.skippedReason) {
      const recipient = feeWallet();
      if (!recipient) return this.retryLater(s, 'creator_sent', 'FEE_COLLECTION_WALLET is not set to a valid Solana address');

      // The full fee: the network fees of these transfers were paid by the client when they paid.
      const feeAmount = round6Down(s.platformFee);
      if (!(feeAmount > 0)) {
        await Settlement.updateOne({ _id: s._id }, { $set: { status: 'completed', lockedUntil: null, feeTransfer: { amount: 0, skippedReason: 'No platform fee' } } });
        return Settlement.findById(s._id);
      }

      const sent = await this.send({ walletId: clientWallet.switchWalletId, recipient, amount: feeAmount });
      if (sent.retry) return this.retryLater(s, 'creator_sent', `Fee transfer refused: ${sent.message}`, sent.detail);
      if (sent.unknown) {
        await Settlement.updateOne({ _id: s._id }, { $set: { 'feeTransfer.recipient': recipient, 'feeTransfer.amount': feeAmount } });
        return this.flag(s, `Fee transfer outcome unknown, check Switch before doing anything: ${sent.message}`);
      }
      await Settlement.updateOne({ _id: s._id }, {
        $set: { feeTransfer: { amount: feeAmount, recipient, hash: sent.hash, result: sent.result, sentAt: new Date() } }
      });
      console.log(`[Settlement] ${s.key}: ${feeAmount} USDC platform fee sent (${sent.hash || 'no hash yet'})`);
    }

    await Settlement.updateOne({ _id: s._id }, { $set: { status: 'completed', lockedUntil: null, lastError: null } });
    return Settlement.findById(s._id);
  }

  /**
   * Credits the creator's balance for a settlement whose transfer Switch accepted. Runs once: the flag flips
   * in the same database transaction as the credit, so a retry or a second process can't credit twice.
   * Older settlements (no flag) were credited at release and are left alone.
   */
  async creditCreator(s) {
    if (!(s.creatorAmount > 0)) return false;
    const session = await mongoose.startSession();
    let credited = false;
    try {
      await session.withTransaction(async () => {
        credited = false;
        const claimed = await Settlement.findOneAndUpdate(
          { _id: s._id, creatorCredited: false, 'creatorTransfer.sentAt': { $exists: true } },
          { $set: { creatorCredited: true } },
          { session, new: true }
        );
        if (!claimed) return;
        const now = new Date();
        await User.updateOne(
          { _id: claimed.creator },
          {
            $inc: { 'wallet.balance': claimed.creatorAmount, balance: claimed.creatorAmount, 'wallet.totalEarnings': claimed.creatorAmount, totalEarnings: claimed.creatorAmount },
            $set: { 'wallet.lastUpdated': now, lastUpdated: now }
          },
          { session }
        );
        const hash = claimed.creatorTransfer?.hash;
        if (claimed.earningTx) {
          await Transaction.updateOne(
            { _id: claimed.earningTx },
            { $set: { status: 'completed', completedAt: now, ...(hash ? { transactionHash: hash } : {}) } },
            { session }
          );
        }
        credited = true;
      });
    } finally {
      await session.endSession();
    }
    if (credited) {
      console.log(`[Settlement] ${s.key}: creator credited ${s.creatorAmount} USDC`);
      try {
        let title = '';
        if (s.kind === 'booking') title = (await require('../models/Booking').findById(s.ref).select('serviceTitle').lean())?.serviceTitle || '';
        await require('./notificationService').createNotification({
          recipient: s.creator,
          type: 'payment_received',
          title: 'Payment received',
          message: `${s.creatorAmount} USDC${title ? ` for "${title}"` : ''} is in your wallet.`,
          link: '/wallet'
        });
      } catch (err) {
        console.warn(`[Settlement] ${s.key}: credit notice not sent:`, err.message);
      }
    }
    return credited;
  }

  /** USDC released to this creator that has not reached their wallet yet. */
  async arrivingFor(userId) {
    const rows = await Settlement.find({ creator: userId, creatorAmount: { $gt: 0 }, status: { $ne: 'completed' }, 'creatorTransfer.sentAt': { $exists: false } })
      .select('creatorAmount').lean();
    return round6Down(rows.reduce((sum, r) => sum + (r.creatorAmount || 0), 0));
  }

  /** Kept for callers; money not yet credited is never shown as arriving. */
  async arrivingNote() {
    return '';
  }

  /** Picks up settlements that are due (new, refused earlier, or waiting on the fee) and stale claims. */
  async runDue(limit = 20) {
    const now = new Date();
    // A claim that stayed "processing" past its lock means the process stopped mid-transfer: never resend.
    const stale = await Settlement.find({ status: 'processing', lockedUntil: { $lt: now } }).limit(limit);
    for (const s of stale) await this.flag(s, 'Stopped while sending; check Switch before doing anything');

    const due = await Settlement.find({ status: { $in: ['pending', 'failed', 'creator_sent'] }, nextAttemptAt: { $lte: now } })
      .select('key').limit(limit).lean();
    for (const { key } of due) {
      try {
        await this.process(key);
      } catch (err) {
        console.error(`[Settlement] ${key}:`, err.message);
      }
    }
  }

  start(intervalMs = 2 * 60 * 1000) {
    if (this.timer) return;
    this.timer = setInterval(() => this.runDue().catch((e) => console.error('[Settlement] run failed:', e.message)), intervalMs);
    setTimeout(() => this.runDue().catch(() => {}), 15000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

module.exports = new SettlementService();
module.exports.feeWallet = feeWallet;
