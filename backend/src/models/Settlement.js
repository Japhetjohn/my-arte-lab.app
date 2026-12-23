const mongoose = require('mongoose');

/**
 * On-chain settlement of a released escrow.
 *
 * Releasing escrow takes it off the client's ledger. The USDC itself still sits in the client's Switch
 * wallet, so after the release we send it on-chain, and only then credit the creator's balance:
 *   1. creatorAmount  -> the creator's Switch wallet (so the creator can withdraw it)
 *   2. platformFee    -> FEE_COLLECTION_WALLET, in full
 * The network fees of these transfers were paid by the client when paying (`networkFee`), so the creator
 * gets exactly their share and MyArteLab exactly its fee.
 *
 * One document per released booking/project (unique `key`), so a transfer can never be sent twice.
 * A transfer whose outcome is unknown (timeout, 5xx, no hash) is NEVER retried automatically: the
 * settlement is flagged `needs_review` for a person to check on Switch.
 */
const transferSchema = new mongoose.Schema({
  amount: Number,
  recipient: String,
  hash: String,
  result: mongoose.Schema.Types.Mixed,
  sentAt: Date,
  skippedReason: String
}, { _id: false });

const settlementSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  kind: { type: String, enum: ['booking', 'project', 'verification'], required: true },
  ref: { type: mongoose.Schema.Types.ObjectId, required: true },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  creator: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true },
  creatorAmount: { type: Number, required: true },
  platformFee: { type: Number, required: true },
  // Network fees for the transfers below, quoted from Switch and paid by the payer up front.
  networkFee: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['pending', 'processing', 'creator_sent', 'completed', 'failed', 'needs_review'],
    default: 'pending',
    index: true
  },
  creatorTransfer: transferSchema,
  feeTransfer: transferSchema,
  attempts: { type: Number, default: 0 },
  lockedUntil: Date,
  nextAttemptAt: { type: Date, default: Date.now },
  lastError: String,
  // Switch's full answer to the last refused transfer (status, body, request id), for support.
  lastErrorDetail: mongoose.Schema.Types.Mixed,
  // The creator's balance is credited only when Switch accepts their transfer, exactly once.
  // false = not credited yet; missing = an older settlement credited at release.
  creatorCredited: Boolean,
  earningTx: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' },
  // Hash of the on-chain arrival in the creator's wallet, once seen, so it is not counted as a deposit.
  arrivalHash: String
}, { timestamps: true });

settlementSchema.index({ status: 1, nextAttemptAt: 1 });
settlementSchema.index({ creator: 1, status: 1 });

module.exports = mongoose.models.Settlement || mongoose.model('Settlement', settlementSchema);
