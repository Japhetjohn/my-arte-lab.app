const crypto = require('crypto');
const User = require('../models/User');
const SwitchWallet = require('../models/SwitchWallet');
const WithdrawalTransaction = require('../models/WithdrawalTransaction');
const switchService = require('./switchService');
const ledgerService = require('./ledgerService');

function opError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  err.statusCode = status;
  err.isOperational = true;
  return err;
}

class WithdrawalService {
  /**
   * Orchestrates complete off-ramp withdrawal flow:
   * 1. Validates inputs and beneficiary
   * 2. Checks idempotency
   * 3. Fetches fresh guaranteed quote from Switch
   * 4. Atomically reserves user USDC balance
   * 5. Initiates payout on Switch API
   * 6. Updates state machine with timeout protection
   * 
   * @param {object} params
   * @param {object} params.user - Authenticated user object or ID
   * @param {number} params.amount - USDC amount to withdraw
   * @param {string} params.country - 2-letter ISO country code
   * @param {string} params.currency - Destination fiat currency code
   * @param {string} [params.channel='BANK'] - Payout channel (BANK, MOBILEMONEY)
   * @param {object} params.beneficiary - Recipient details
   * @param {string} [params.idempotencyKey] - Client deduplication key
   * @param {string} [params.narration] - Memo
   * @param {string} [params.reason='SERVICE_CHARGES']
   * @returns {Promise<object>} Withdrawal transaction result
   */
  async initiateWithdrawal({
    user,
    amount,
    country,
    currency,
    channel = 'BANK',
    beneficiary,
    idempotencyKey,
    narration = 'MyArteLab Payout',
    reason = 'SERVICE_CHARGES'
  }) {
    if (!user) {
      const err = new Error('User is required for withdrawal initiation');
      err.status = 400;
      throw err;
    }
    const userId = user._id || user;
    const numAmount = parseFloat(Number(amount).toFixed(6));

    if (isNaN(numAmount) || numAmount <= 0) {
      throw new Error('Please provide a valid withdrawal amount greater than 0');
    }

    if (!country || typeof country !== 'string' || country.trim().length !== 2) {
      throw new Error('A valid 2-letter ISO country code is required');
    }

    if (!currency || typeof currency !== 'string' || currency.trim().length < 2) {
      throw new Error('A valid fiat currency code is required');
    }

    if (!beneficiary || typeof beneficiary !== 'object') {
      throw new Error('Beneficiary payment details are required');
    }

    const { normalizeCountryCode, resolveEnvironment, SWITCH_ONRAMP_ACTIVE, SWITCH_OFFRAMP_SANDBOX_ACTIVE, SWITCH_OFFRAMP_SANDBOX_BLOCKED, getCountryName, getLiveOfframpActiveSet } = require('../utils/countryUtils');
    const cleanCountry = normalizeCountryCode(country) || country.trim().toUpperCase();
    const cleanCurrency = currency.trim().toUpperCase();
    const cleanChannel = (channel || 'BANK').trim().toUpperCase();

    // Pre-flight corridor capability check based on environment
    const currentEnv = resolveEnvironment();
    if (currentEnv === 'production') {
      const liveActive = getLiveOfframpActiveSet();
      if (!liveActive.has(cleanCountry)) {
        if (SWITCH_ONRAMP_ACTIVE.has(cleanCountry) || SWITCH_OFFRAMP_SANDBOX_BLOCKED.has(cleanCountry)) {
          const err = new Error(`Local currency payout for ${getCountryName(cleanCountry)} is awaiting Switch provider activation on this production account. Please withdraw via Direct Solana USDC.`);
          err.status = 400;
          throw err;
        } else {
          const err = new Error(`Local currency payout is not supported for ${getCountryName(cleanCountry)}. Please withdraw via Direct Solana USDC.`);
          err.status = 400;
          throw err;
        }
      }
    } else {
      if (!SWITCH_OFFRAMP_SANDBOX_ACTIVE.has(cleanCountry)) {
        if (SWITCH_OFFRAMP_SANDBOX_BLOCKED.has(cleanCountry)) {
          const err = new Error(`Local currency payout for ${getCountryName(cleanCountry)} is awaiting Switch provider activation in this sandbox environment. Please withdraw via Direct Solana USDC.`);
          err.status = 400;
          throw err;
        } else {
          const err = new Error(`Local currency payout is not supported for ${getCountryName(cleanCountry)}. Please withdraw via Direct Solana USDC.`);
          err.status = 400;
          throw err;
        }
      }
    }

    // 1. Resolve idempotency key (prevent double clicks & repeat submissions)
    const resolvedKey = idempotencyKey
      ? String(idempotencyKey).trim()
      : crypto.createHash('sha256').update(`${userId}-${cleanCountry}-${cleanCurrency}-${numAmount}-${Math.floor(Date.now() / (3 * 60 * 1000))}`).digest('hex');

    // Check for existing withdrawal under this idempotency key
    const existingTx = await WithdrawalTransaction.findOne({
      user: userId,
      idempotencyKey: resolvedKey
    });

    if (existingTx) {
      return {
        success: true,
        message: 'Existing withdrawal returned (idempotent)',
        data: this._formatWithdrawalResponse(existingTx)
      };
    }

    // 2. Ensure user has an active Switch wallet
    let switchWallet = await switchService.liveWalletRecord(userId).catch(() => SwitchWallet.findOne({ user: userId }));
    if (!switchWallet || !switchWallet.solanaAddress) {
      const userDoc = await User.findById(userId);
      const userName = userDoc?.name || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}`.trim();
      switchWallet = await switchService.getOrCreateUserWallet(userId, userName);
    }

    // Strictly enforce MyArteLab's Solana USDC settlement asset
    const targetAsset = 'solana:usdc';
    const targetNetwork = 'SOLANA';

    // Pre-flight: the live wallet balance must cover the amount plus the network fee Switch charges the
    // sender for it. The fee is quoted live; if Switch can't be reached, nothing is started.
    if (!switchWallet?.switchWalletId) {
      throw opError("Withdrawals aren't available for this account yet.", 400);
    }
    let networkFee;
    {
      let sourceAssetInfo;
      try {
        sourceAssetInfo = await switchService.resolveWalletSourceAsset(switchWallet.switchWalletId);
      } catch {
        throw opError("Couldn't check your wallet right now. Try again in a minute.", 503);
      }
      networkFee = Math.round(Number(await switchService.getNetworkTransferFee({
        walletId: switchWallet.switchWalletId,
        amount: numAmount,
        asset: targetAsset
      })) * 1e6) / 1e6;
      // Escrow, withdrawals in flight and unsent settlements also sit in this wallet; they are not spendable.
      const liveBal = Number(sourceAssetInfo?.balance) - (await require('./settlementService').heldOnChain(userId));
      if (isNaN(liveBal)) {
        throw opError("Couldn't check your wallet right now. Try again in a minute.", 503);
      }
      const maxSpendable = Math.max(0, Math.floor((liveBal - networkFee) * 100) / 100);
      if (numAmount + networkFee > liveBal + 1e-9) {
        const arrivingNote = await require('./settlementService').arrivingNote(userId);
        throw opError(`${arrivingNote}Not enough USDC for this withdrawal and its ${networkFee} USDC network fee. You can withdraw up to ${maxSpendable.toFixed(2)} USDC.`, 400);
      }
    }
    const held = Math.round((numAmount + networkFee) * 1e6) / 1e6;

    const devFeeRecipient = process.env.FEE_COLLECTION_WALLET;
    const quote = await switchService.getOfframpQuote({
      amount: numAmount,
      country: cleanCountry,
      currency: cleanCurrency,
      channel: cleanChannel,
      wallet: switchWallet?.solanaAddress || undefined,
      asset: targetAsset,
      developerFee: 1,
      developerRecipient: devFeeRecipient
    });

    const destinationAmount = quote.destination?.amount;
    const exchangeRate = quote.rate;
    const quoteExpiry = quote.expiry ? new Date(quote.expiry) : new Date(Date.now() + 10 * 60 * 1000);

    // 4. ATOMIC BALANCE RESERVATION: Lock funds in user's pendingWithdrawal
    // If availableBalance < numAmount, this throws an error immediately and aborts.
    const reservation = await ledgerService.reserveWithdrawalBalance(userId, held);

    // 5. Generate unique reference UUID
    const reference = crypto.randomUUID();
    const userFullName = user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'MyArteLab User';

    const normalizedBeneficiary = {
      holderType: beneficiary.holderType || beneficiary.holder_type || 'INDIVIDUAL',
      holderName: beneficiary.holderName || beneficiary.holder_name || beneficiary.accountName || userFullName,
      accountName: beneficiary.accountName || beneficiary.account_name || beneficiary.holderName || userFullName,
      accountNumber: beneficiary.accountNumber || beneficiary.account_number,
      bankCode: beneficiary.bankCode || beneficiary.bank_code,
      bankName: beneficiary.bankName || beneficiary.bank_name,
      mobileNetwork: beneficiary.mobileNetwork || beneficiary.mobile_network || beneficiary.bankCode,
      mobileNumber: beneficiary.mobileNumber || beneficiary.mobile_number || beneficiary.accountNumber
    };

    // 6. Create WithdrawalTransaction record with status 'reserved'.
    // The unique (user, idempotencyKey) index makes this the hard guard against simultaneous duplicate
    // requests: the loser of the race releases its own reservation and returns the existing withdrawal.
    let withdrawalTx;
    try {
      withdrawalTx = await WithdrawalTransaction.create({
      user: userId,
      idempotencyKey: resolvedKey,
      reference,
      sourceAsset: targetAsset,
      sourceNetwork: targetNetwork,
      amountUsdc: numAmount,
      networkFeeUsdc: networkFee,
      destinationCountry: cleanCountry,
      destinationCurrency: cleanCurrency,
      destinationAmount,
      payoutChannel: cleanChannel === 'MOBILE_MONEY' ? 'MOBILEMONEY' : cleanChannel,
      exchangeRate,
      fee: quote.fee || { total: 0, platform: 0, developer: 0, currency: 'USD' },
      quoteDetails: {
        rate: exchangeRate,
        expiry: quoteExpiry,
        settlementTime: quote.settlement || 'INSTANT',
        rawQuote: quote
      },
      beneficiary: normalizedBeneficiary,
      narration: (narration || 'MyArteLab Payout').trim(),
      reason: reason || 'SERVICE_CHARGES',
      status: 'reserved',
      switchStatus: 'INITIATED',
      reservation: {
        isReserved: true,
        reservedAt: new Date()
      }
    });
    } catch (createErr) {
      await ledgerService.releaseWithdrawalReservation(userId, held);
      if (createErr && createErr.code === 11000) {
        const winner = await WithdrawalTransaction.findOne({ user: userId, idempotencyKey: resolvedKey });
        if (winner) {
          return {
            success: true,
            message: 'Existing withdrawal returned (idempotent)',
            data: this._formatWithdrawalResponse(winner)
          };
        }
      }
      throw createErr;
    }

    // Visible in transaction history from the start (pending rows never affect balances).
    await ledgerService.upsertWithdrawalLedgerRecord(withdrawalTx, 'pending');

    // 7. Initiate payout on Switch API
    const callbackUrl = process.env.SWITCH_CALLBACK_URL || 'https://app.myartelab.com/webhooks';
    let switchInitiateResult;

    try {
      switchInitiateResult = await switchService.initiateOfframp({
        amount: numAmount,
        country: cleanCountry,
        currency: cleanCurrency,
        channel: cleanChannel,
        reference,
        callbackUrl,
        beneficiary: {
          holder_type: normalizedBeneficiary.holderType,
          holder_name: normalizedBeneficiary.holderName,
          account_number: normalizedBeneficiary.accountNumber,
          bank_code: normalizedBeneficiary.bankCode,
          mobile_number: normalizedBeneficiary.mobileNumber,
          mobile_network: normalizedBeneficiary.mobileNetwork
        },
        narration: withdrawalTx.narration,
        reason: withdrawalTx.reason,
        wallet: switchWallet?.switchWalletId || switchWallet?.solanaAddress,
        asset: targetAsset,
        developerFee: 1, // 1% internal platform fee parameter
        developerRecipient: devFeeRecipient
      });

      // 8. If Switch generated a one-time deposit address for off-ramp funding, execute the transfer from user's Switch wallet
      if (switchInitiateResult.deposit?.address && switchWallet?.switchWalletId) {
        const depositAddress = switchInitiateResult.deposit.address;
        const depositAmount = Number(switchInitiateResult.deposit.amount) || numAmount;
        const depositAsset = switchInitiateResult.deposit.asset || targetAsset || 'solana:usdc';

        // Update transaction records with provider deposit asset & network
        if (switchInitiateResult.deposit.asset) {
          withdrawalTx.sourceAsset = switchInitiateResult.deposit.asset;
        }
        if (switchInitiateResult.deposit.network) {
          withdrawalTx.sourceNetwork = switchInitiateResult.deposit.network;
        }

        // Idempotency check: Ensure this withdrawal has not already executed funding
        if (!withdrawalTx.metadata?.fundedAt && !withdrawalTx.metadata?.transferResult) {
          try {
            console.log(`[WithdrawalService] Funding Switch offramp ${reference}: transferring ${depositAmount} USDC from wallet ${switchWallet.switchWalletId} to ${depositAddress} (${depositAsset})`);
            const transferRes = await switchService.transferFunds({
              walletId: switchWallet.switchWalletId,
              asset: depositAsset,
              recipient: depositAddress,
              amount: depositAmount
            });
            console.log(`[WithdrawalService] Funding transfer submitted for ${reference}:`, transferRes);

            if (!withdrawalTx.metadata) withdrawalTx.metadata = {};
            withdrawalTx.metadata.transferResult = transferRes;
            withdrawalTx.metadata.switchDepositAddress = depositAddress;
            withdrawalTx.metadata.switchDepositAmount = depositAmount;
            withdrawalTx.metadata.switchDepositAsset = depositAsset;
            withdrawalTx.metadata.fundedAt = new Date();

            // Notify Switch engine immediately of the deposit via confirmPayment
            const txHash = transferRes?.hash || transferRes?.signature || transferRes?.txHash || transferRes?.id;
            try {
              console.log(`[WithdrawalService] Confirming payment for offramp ${reference} with hash: ${txHash || 'none'}`);
              const confirmRes = await switchService.confirmPayment({
                reference,
                hash: txHash
              });
              console.log(`[WithdrawalService] Payment confirmed for ${reference}:`, confirmRes);
              withdrawalTx.metadata.confirmPaymentResult = confirmRes;
            } catch (confirmErr) {
              console.warn(`[WithdrawalService] Non-blocking confirmPayment notice for ${reference}:`, confirmErr.message);
            }
          } catch (transferErr) {
            const isTimeout = transferErr.name === 'AbortError' || 
              transferErr.code === 'UND_ERR_CONNECT_TIMEOUT' || 
              transferErr.message?.includes('timed out');

            if (isTimeout) {
              console.warn(`[WithdrawalService] Switch transfer timed out for ${reference}. Keeping reservation locked for confirmation.`);
              withdrawalTx.status = 'processing';
              withdrawalTx.switchStatus = 'TRANSFER_PENDING';
              withdrawalTx.failureReason = 'Transfer request timed out; awaiting blockchain confirmation';
              if (!withdrawalTx.metadata) withdrawalTx.metadata = {};
              withdrawalTx.metadata.switchDepositAddress = depositAddress;
              withdrawalTx.metadata.switchDepositAsset = depositAsset;
              await withdrawalTx.save();

              return {
                success: true,
                message: 'Withdrawal submitted. Transfer confirmation is pending blockchain settlement.',
                data: this._formatWithdrawalResponse(withdrawalTx)
              };
            }

            console.error(`[WithdrawalService] Switch transfer rejected for ${reference}:`, transferErr.message, transferErr.data || '');

            // Provider reconciliation guard: Before releasing reservation, check if Switch already ingested or processed the deposit
            try {
              const livePayment = await switchService.getPaymentStatus(reference);
              const provStatus = (livePayment?.status || '').toUpperCase();
              if (['PROCESSING', 'COMPLETED', 'PAID', 'AWAITING_PAYOUT'].includes(provStatus) || livePayment?.meta?.hash) {
                console.log(`[WithdrawalService] Switch transfer returned error but provider status is ${provStatus} (hash: ${livePayment?.meta?.hash}). Keeping reservation in processing.`);
                withdrawalTx.status = 'processing';
                withdrawalTx.switchStatus = provStatus || 'PROCESSING';
                if (!withdrawalTx.metadata) withdrawalTx.metadata = {};
                withdrawalTx.metadata.switchDepositAddress = depositAddress;
                withdrawalTx.metadata.switchDepositAsset = depositAsset;
                withdrawalTx.metadata.livePayment = livePayment;
                await withdrawalTx.save();

                return {
                  success: true,
                  message: 'Withdrawal submitted and recognized by payment provider.',
                  data: this._formatWithdrawalResponse(withdrawalTx)
                };
              }
            } catch (statusLookupErr) {
              // Non-blocking; proceed to safe release if provider lookup confirms no active payment
            }

            await ledgerService.releaseWithdrawalReservation(userId, held);

            let failureReasonMsg = `Funding transfer failed: ${transferErr.message}`;
            if (transferErr.message?.includes('On-chain execution error')) {
              failureReasonMsg = 'Funding transfer failed: On-chain execution error during simulation. Please verify wallet balance and network availability.';
            }

            withdrawalTx.status = 'failed';
            withdrawalTx.switchStatus = 'FAILED';
            withdrawalTx.failureReason = failureReasonMsg;
            withdrawalTx.reservation.isReserved = false;
            withdrawalTx.reservation.releasedAt = new Date();
            await withdrawalTx.save();
            await ledgerService.upsertWithdrawalLedgerRecord(withdrawalTx, 'failed', { 'metadata.failureReason': failureReasonMsg });

            transferErr.status = transferErr.status || transferErr.statusCode || 400;
            transferErr.statusCode = transferErr.statusCode || transferErr.status || 400;
            transferErr.isOperational = true;
            throw transferErr;
          }
        }
      }

      // Update status to processing on successful call
      await ledgerService.upsertWithdrawalLedgerRecord(withdrawalTx, 'processing');
      withdrawalTx.status = 'processing';
      withdrawalTx.switchStatus = switchInitiateResult.status || 'PROCESSING';
      withdrawalTx.switchReference = switchInitiateResult.reference || reference;
      if (!withdrawalTx.metadata) withdrawalTx.metadata = {};
      withdrawalTx.metadata.developerFee = 1;
      withdrawalTx.metadata.developerRecipient = devFeeRecipient;
      await withdrawalTx.save();

      return {
        success: true,
        message: 'Withdrawal initiated and processing',
        data: this._formatWithdrawalResponse(withdrawalTx)
      };
    } catch (apiErr) {
      if (withdrawalTx.status === 'failed') {
        throw apiErr;
      }

      const isTimeout = apiErr.name === 'AbortError' || 
        apiErr.code === 'UND_ERR_CONNECT_TIMEOUT' || 
        apiErr.message?.includes('timed out');

      if (isTimeout) {
        // TIMEOUT SAFETY: Do NOT release reservation! Payout may have reached Switch rails.
        console.warn(`[WithdrawalService] Switch initiate timed out for ${reference}. Keeping reservation locked for webhook reconciliation.`);
        withdrawalTx.status = 'processing';
        withdrawalTx.switchStatus = 'UNKNOWN';
        withdrawalTx.failureReason = 'Initiation request timed out; awaiting webhook confirmation';
        await withdrawalTx.save();

        return {
          success: true,
          message: 'Withdrawal submitted. Confirmation is pending blockchain/bank settlement.',
          data: this._formatWithdrawalResponse(withdrawalTx)
        };
      }

      // Synchronous API validation error (e.g. invalid bank account number)
      console.error(`[WithdrawalService] Switch initiate rejected for ${reference}:`, apiErr.message);
      
      // Release the reserved balance safely
      await ledgerService.releaseWithdrawalReservation(userId, held);

      withdrawalTx.status = 'failed';
      withdrawalTx.switchStatus = 'FAILED';
      withdrawalTx.failureReason = apiErr.message;
      withdrawalTx.reservation.isReserved = false;
      withdrawalTx.reservation.releasedAt = new Date();
      await withdrawalTx.save();
      await ledgerService.upsertWithdrawalLedgerRecord(withdrawalTx, 'failed', { 'metadata.failureReason': apiErr.message });

      // Preserve status code and mark operational for user-facing error response
      apiErr.status = apiErr.status || apiErr.statusCode || 400;
      apiErr.statusCode = apiErr.statusCode || apiErr.status || 400;
      apiErr.isOperational = true;

      throw apiErr;
    }
  }

  /**
   * Syncs live status of an in-flight withdrawal by polling Switch API.
   * 
   * @param {string} reference
   * @param {string|ObjectId} userId
   * @returns {Promise<object>} Current withdrawal transaction state
   */
  async getWithdrawalStatus(reference, userId) {
    const withdrawalTx = await WithdrawalTransaction.findOne({
      reference,
      user: userId
    });

    if (!withdrawalTx) {
      throw new Error('Withdrawal transaction not found');
    }

    if (['reserved', 'processing'].includes(withdrawalTx.status)) {
      try {
        const statusRes = await switchService.getPaymentStatus(withdrawalTx.reference);
        const switchStatus = statusRes?.status;

        if (switchStatus && switchStatus !== withdrawalTx.switchStatus) {
          withdrawalTx.switchStatus = switchStatus;

          if (switchStatus === 'COMPLETED') {
            await ledgerService.settleCompletedWithdrawal(withdrawalTx);
          } else if (['FAILED', 'REVERSED', 'EXPIRED'].includes(switchStatus)) {
            await ledgerService.handleFailedOrReversedWithdrawal(withdrawalTx, switchStatus, statusRes?.message);
          } else if (['PROCESSING', 'SCHEDULED', 'BLOCKED'].includes(switchStatus)) {
            // Still in flight (BLOCKED = held by the provider): keep the reservation, never release.
            withdrawalTx.status = 'processing';
            await withdrawalTx.save();
          } else {
            await withdrawalTx.save();
          }
        } else if (switchStatus === 'AWAITING_DEPOSIT') {
          // If the deposit window has expired without funding (>30 minutes old), release reservation
          const ageMs = Date.now() - new Date(withdrawalTx.createdAt).getTime();
          // Never release if a funding transfer was attempted (it may have landed after a timeout).
          const transferAttempted = Boolean(withdrawalTx.metadata?.fundedAt || withdrawalTx.metadata?.switchDepositAddress || withdrawalTx.metadata?.transferResult);
          if (ageMs > 30 * 60 * 1000 && !transferAttempted) {
            console.log(`[WithdrawalService] Withdrawal ${reference} expired in AWAITING_DEPOSIT without funding. Releasing reservation.`);
            await ledgerService.handleFailedOrReversedWithdrawal(
              withdrawalTx,
              'EXPIRED',
              'Switch off-ramp deposit window expired (30m) without wallet transfer'
            );
          }
        }
      } catch (pollErr) {
        // Switch never created it (the start request timed out) and no USDC was sent for it: after a day,
        // close it as failed and release what was held. Nothing left the wallet, so nothing is refunded.
        const ageMs = Date.now() - new Date(withdrawalTx.createdAt).getTime();
        const transferAttempted = Boolean(withdrawalTx.metadata?.fundedAt || withdrawalTx.metadata?.switchDepositAddress || withdrawalTx.metadata?.transferResult);
        if (/not found/i.test(pollErr.message || '') && ageMs > 24 * 60 * 60 * 1000 && !transferAttempted) {
          await ledgerService.handleFailedOrReversedWithdrawal(withdrawalTx, 'EXPIRED', 'Never created at Switch; no USDC was sent');
        } else {
          console.warn(`[WithdrawalService] Could not sync Switch payment status for ${reference}:`, pollErr.message);
        }
      }
    }

    // Refresh after potential settlement
    const freshTx = await WithdrawalTransaction.findById(withdrawalTx._id);
    return this._formatWithdrawalResponse(freshTx);
  }

  /** Hourly: re-check withdrawals still in flight after an hour, so none stays stuck unseen. */
  async sweepStuckWithdrawals(limit = 20) {
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const stuck = await WithdrawalTransaction.find({ status: { $in: ['reserved', 'processing'] }, createdAt: { $lt: hourAgo } })
      .sort({ createdAt: 1 }).limit(limit).select('reference user').lean();
    for (const w of stuck) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await this.getWithdrawalStatus(w.reference, w.user);
      } catch (err) {
        console.warn(`[WithdrawalService] sweep ${w.reference}:`, err.message);
      }
    }
    return stuck.length;
  }

  /**
   * Formats safe public response for withdrawal transactions.
   * @private
   */
  _formatWithdrawalResponse(tx) {
    return {
      reference: tx.reference,
      status: tx.status,
      switchStatus: tx.switchStatus,
      amountUsdc: tx.amountUsdc,
      sourceAsset: tx.sourceAsset,
      destinationAmount: tx.destinationAmount,
      destinationCurrency: tx.destinationCurrency,
      destinationCountry: tx.destinationCountry,
      exchangeRate: tx.exchangeRate,
      payoutChannel: tx.payoutChannel,
      fee: tx.fee,
      beneficiary: {
        accountName: tx.beneficiary?.accountName || tx.beneficiary?.holderName,
        accountNumber: tx.beneficiary?.accountNumber,
        bankName: tx.beneficiary?.bankName,
        bankCode: tx.beneficiary?.bankCode,
        mobileNetwork: tx.beneficiary?.mobileNetwork,
        mobileNumber: tx.beneficiary?.mobileNumber
      },
      reservation: {
        isReserved: tx.reservation?.isReserved,
        reservedAt: tx.reservation?.reservedAt,
        settledAt: tx.reservation?.settledAt,
        releasedAt: tx.reservation?.releasedAt
      },
      failureReason: tx.failureReason || null,
      createdAt: tx.createdAt,
      updatedAt: tx.updatedAt
    };
  }
}

module.exports = new WithdrawalService();
