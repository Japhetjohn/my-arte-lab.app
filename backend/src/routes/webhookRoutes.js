const express = require('express');
const router = express.Router();
const switchService = require('../services/switchService');
const ledgerService = require('../services/ledgerService');
const FundingTransaction = require('../models/FundingTransaction');
const Transaction = require('../models/Transaction');
const crypto = require('crypto');
const WebhookEvent = require('../models/WebhookEvent');
const WithdrawalTransaction = require('../models/WithdrawalTransaction');

const IN_FLIGHT_PROVIDER_STATUSES = ['PROCESSING', 'SCHEDULED', 'BLOCKED'];

/**
 * Switch Webhook Handler
 * Endpoint: POST /webhooks or POST /api/webhooks or POST /api/webhooks/switch
 *
 * - Verifies the HMAC-SHA256 signature (and the timestamp when Switch sends one).
 * - Replay/duplicate protection: each verified delivery is recorded in WebhookEvent (keyed by
 *   x-switch-event-id, or a hash of the signed body). A delivery already processed successfully is
 *   acknowledged without being processed again. All ledger effects are also idempotent on their own.
 * - If processing fails, responds 500 so Switch retries (Switch retries unacknowledged webhooks); the
 *   handlers are idempotent, so a retry cannot double-credit or double-debit.
 */
const handleSwitchWebhook = async (req, res) => {
  const signatureHeader = req.headers['x-switch-signature'];
  const timestampHeader = req.headers['x-switch-timestamp'];
  const rawBody = req.rawBody || (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));

  // 1. Signature & timestamp check (unchanged)
  const verification = switchService.verifyWebhookSignature(rawBody, signatureHeader, timestampHeader);

  if (!verification.isValid) {
    console.warn(`[Switch Webhook] Verification failed from ${req.ip}: ${verification.reason}`);
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: Invalid webhook signature or timestamp',
      error: verification.reason
    });
  }

  // 2. Extract event data safely
  const payload = req.body || {};
  const data = payload.data || payload;
  const eventType = payload.type || data.type || 'UNKNOWN_EVENT';
  const switchStatus = String(payload.status || data.status || '').toUpperCase();
  const reference = payload.reference || data.reference;
  const bodyString = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  const eventId = String(req.headers['x-switch-event-id'] || `sha256:${crypto.createHash('sha256').update(bodyString).digest('hex')}`);

  // 3. Duplicate / replay protection
  let eventRecord = null;
  try {
    eventRecord = await WebhookEvent.findOneAndUpdate(
      { eventId, provider: 'switch' },
      {
        $setOnInsert: {
          eventId,
          provider: 'switch',
          eventType: String(eventType),
          payload,
          signature: String(signatureHeader)
        },
        $inc: { retryCount: 1 }
      },
      { upsert: true, new: true }
    );
    if (eventRecord.processed) {
      console.log(`[Switch Webhook] Duplicate delivery ${eventId} ignored (already processed).`);
      return res.status(200).json({ success: true, duplicate: true, message: 'Webhook already processed' });
    }
  } catch (recordErr) {
    // Recording is defence-in-depth; processing below is idempotent, so continue.
    console.warn(`[Switch Webhook] Could not record event ${eventId}: ${recordErr.message}`);
  }

  console.log(`[Switch Webhook] Verified event received. Type: ${eventType}, Status: ${switchStatus}, Ref: ${reference || 'N/A'}`);

  const errors = [];

  // 4. Switch Wallet direct receive webhooks (e.g. Solana USDC received)
  const isExplicitReceive = eventType === 'receive' || eventType === 'WALLET_RECEIVE' || data.type === 'receive' || data.type === 'WALLET_RECEIVE';
  const isOutgoingOrPayout = ['send', 'OFFRAMP', 'WITHDRAWAL', 'payout'].includes(eventType) || ['send', 'OFFRAMP', 'WITHDRAWAL', 'payout'].includes(data.type);

  if (isExplicitReceive && !isOutgoingOrPayout) {
    try {
      const solanaDepositService = require('../services/solanaDepositService');
      const receiveResult = await solanaDepositService.processSwitchWalletReceiveWebhook(payload);
      console.log(`[Switch Webhook] Wallet receive event processed:`, receiveResult);
    } catch (walletErr) {
      console.error(`[Switch Webhook] Error processing wallet receive webhook:`, walletErr.message);
      errors.push(`receive: ${walletErr.message}`);
    }
  }

  // 5. Update matching FundingTransaction or WithdrawalTransaction if reference exists
  if (reference) {
    try {
      // 5A. FundingTransaction (on-ramp)
      const fundingTx = await FundingTransaction.findOne({ reference });
      if (fundingTx) {
        const alreadyRecorded = fundingTx.webhookEvents.some(
          e => e.status === switchStatus && (Date.now() - new Date(e.timestamp).getTime()) < 30000
        );

        if (!alreadyRecorded) {
          fundingTx.webhookEvents.push({
            eventId: req.headers['x-switch-event-id'] || crypto.randomUUID(),
            status: switchStatus,
            timestamp: new Date(),
            payload: data
          });

          const isFinal = fundingTx.isCredited || ['completed', 'failed', 'reversed', 'expired'].includes(fundingTx.status);

          if (switchStatus && fundingTx.isCredited && switchStatus !== 'COMPLETED') {
            // Already credited: a later FAILED/REVERSED/EXPIRED must not silently flip the history row to
            // failed while the balance stays credited, and must not auto-debit the user either.
            fundingTx.metadata = {
              ...(fundingTx.metadata || {}),
              needsReview: true,
              reviewReason: `Provider reported ${switchStatus} after this deposit was credited. No automatic balance change.`
            };
            fundingTx.markModified('metadata');
            console.error(`[Switch Webhook] REVIEW: funding ${reference} reported ${switchStatus} after crediting.`);
          } else if (switchStatus && !isFinal) {
            fundingTx.switchStatus = switchStatus;
            if (IN_FLIGHT_PROVIDER_STATUSES.includes(switchStatus)) {
              fundingTx.status = 'processing';
              await Transaction.findOneAndUpdate(
                { reference: fundingTx.reference, status: { $in: ['pending', 'processing'] } },
                { status: 'processing', processedAt: new Date() }
              );
            } else if (switchStatus === 'FAILED') {
              fundingTx.status = 'failed';
              await Transaction.findOneAndUpdate(
                { reference: fundingTx.reference, status: { $in: ['pending', 'processing'] } },
                { status: 'failed', failedAt: new Date() }
              );
            } else if (switchStatus === 'REVERSED') {
              fundingTx.status = 'reversed';
              await Transaction.findOneAndUpdate(
                { reference: fundingTx.reference, status: { $in: ['pending', 'processing'] } },
                { status: 'failed', failedAt: new Date() }
              );
            } else if (switchStatus === 'EXPIRED') {
              fundingTx.status = 'expired';
              await Transaction.findOneAndUpdate(
                { reference: fundingTx.reference, status: { $in: ['pending', 'processing'] } },
                { status: 'cancelled', failedAt: new Date() }
              );
            }
          }

          await fundingTx.save();
          console.log(`[Switch Webhook] Funding ${reference} now ${fundingTx.status} (Switch: ${switchStatus})`);
        }

        // Settlement: idempotent, exactly-once credit (guarded by isCredited)
        if (switchStatus === 'COMPLETED') {
          const creditResult = await ledgerService.creditFundingDeposit(fundingTx);
          console.log(`[Switch Webhook] Settlement credit for ${reference}:`, creditResult);
        }
      }

      // 5B. WithdrawalTransaction (off-ramp)
      const withdrawalTx = await WithdrawalTransaction.findOne({ reference });
      if (withdrawalTx) {
        const alreadyRecorded = withdrawalTx.webhookEvents.some(
          e => e.status === switchStatus && (Date.now() - new Date(e.timestamp).getTime()) < 30000
        );

        if (!alreadyRecorded) {
          withdrawalTx.webhookEvents.push({
            eventId: req.headers['x-switch-event-id'] || crypto.randomUUID(),
            status: switchStatus,
            timestamp: new Date(),
            payload: data
          });

          // Monotonic: never downgrade a finished withdrawal's provider status from a late event
          if (switchStatus && ['reserved', 'processing'].includes(withdrawalTx.status)) {
            withdrawalTx.switchStatus = switchStatus;
            if (IN_FLIGHT_PROVIDER_STATUSES.includes(switchStatus)) {
              // SCHEDULED / BLOCKED / PROCESSING: still in flight; the amount stays reserved.
              withdrawalTx.status = 'processing';
            }
          }

          await withdrawalTx.save();
          console.log(`[Switch Webhook] Withdrawal ${reference} event recorded (Switch: ${switchStatus}, Current Status: ${withdrawalTx.status})`);
        }

        // Settlement / failure / reversal: each is an atomic, exactly-once state transition.
        if (switchStatus === 'COMPLETED') {
          const settleResult = await ledgerService.settleCompletedWithdrawal(withdrawalTx);
          console.log(`[Switch Webhook] Withdrawal settlement for ${reference}:`, settleResult);
        } else if (['FAILED', 'REVERSED', 'EXPIRED'].includes(switchStatus)) {
          const failureResult = await ledgerService.handleFailedOrReversedWithdrawal(withdrawalTx, switchStatus, data.message);
          console.log(`[Switch Webhook] Withdrawal ${switchStatus} handled for ${reference}:`, failureResult);
        }
      }
    } catch (dbErr) {
      console.error(`[Switch Webhook] Error updating transaction record for ${reference}:`, dbErr.message);
      errors.push(`reference ${reference}: ${dbErr.message}`);
    }
  }

  if (errors.length > 0) {
    if (eventRecord) {
      await WebhookEvent.updateOne(
        { _id: eventRecord._id },
        { $set: { processed: false, processingError: errors.join('; ').slice(0, 1000) } }
      ).catch(() => {});
    }
    // Not acknowledged: Switch will retry. Safe because processing is idempotent.
    return res.status(500).json({
      success: false,
      retryable: true,
      message: 'Webhook verified but processing failed; it will be retried'
    });
  }

  if (eventRecord) {
    await WebhookEvent.updateOne(
      { _id: eventRecord._id },
      { $set: { processed: true, processedAt: new Date(), processingError: null } }
    ).catch(() => {});
  }

  // 6. Acknowledge receipt to Switch (200 OK)
  return res.status(200).json({
    success: true,
    message: 'Webhook received, verified and processed successfully',
    timestamp: new Date().toISOString()
  });
};

// Health check and probe handlers for external webhook verifiers
const handleWebhookHealth = (req, res) => {
  return res.status(200).json({
    success: true,
    status: 'active',
    service: 'Switch Webhook Receiver',
    endpoint: '/webhooks',
    timestamp: new Date().toISOString()
  });
};

router.get('/switch', handleWebhookHealth);
router.get('/', handleWebhookHealth);
router.head('/switch', (req, res) => res.status(200).end());
router.head('/', (req, res) => res.status(200).end());
router.options('/switch', (req, res) => res.status(204).end());
router.options('/', (req, res) => res.status(204).end());

// Route handlers for Switch webhook payloads (HMAC-SHA256 verified)
router.post('/switch', handleSwitchWebhook);
router.post('/', handleSwitchWebhook);

// Catch-all for unsupported methods or paths
router.all('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Webhook endpoint not found'
  });
});

module.exports = router;
