const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { protect } = require('../middleware/auth');
const mongoose = require('mongoose');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const SwitchWallet = require('../models/SwitchWallet');
const FundingTransaction = require('../models/FundingTransaction');
const WithdrawalTransaction = require('../models/WithdrawalTransaction');
const SolanaDeposit = require('../models/SolanaDeposit');
const switchService = require('../services/switchService');
const ledgerService = require('../services/ledgerService');
const withdrawalService = require('../services/withdrawalService');
const solanaDepositService = require('../services/solanaDepositService');
const { catchAsync } = require('../utils/errorHandler');

/**
 * @route   GET /api/wallet
 * @desc    Get user wallet details and balance summary (including Switch Solana address)
 * @access  Private
 */
router.get('/', protect, catchAsync(async (req, res) => {
  const user = await User.findById(req.user._id).select('wallet balance pendingBalance pendingWithdrawal totalEarnings currency firstName lastName countryCode location');

  if (!user) {
    return res.status(404).json({ success: false, error: 'User not found' });
  }

  // Escrow actually held for this user's bookings and projects (read-only aggregation).
  // Disputed bookings stay protected: their funds were debited when paid and are not spendable, so they
  // are included in the protected total (and also reported separately).
  const Booking = require('../models/Booking');
  const Project = require('../models/Project');
  const HELD_BOOKING_STATUSES = ['confirmed', 'in_progress', 'delivered', 'disputed'];
  // Escrow held per item = its price plus the network fee paid for its release transfers.
  const sumAmount = (docs, field) => docs.reduce((sum, d) => sum + (parseFloat(d[field]) || 0) + (parseFloat(d.networkFee) || 0), 0);

  const [clientBookings, clientProjects, creatorBookings] = await Promise.all([
    Booking.find({ client: req.user._id, status: { $in: HELD_BOOKING_STATUSES }, paymentStatus: 'paid' }).select('amount networkFee status'),
    Project.find({ clientId: req.user._id, status: { $in: ['in_progress', 'delivered'] }, paymentStatus: 'paid' }).select('acceptedAmount networkFee status').catch(() => []),
    Booking.find({ creator: req.user._id, status: { $in: HELD_BOOKING_STATUSES }, paymentStatus: 'paid' }).select('amount creatorAmount status')
  ]);
  const round6 = (n) => Math.round((Number(n) || 0) * 1e6) / 1e6;
  const escrowBalance = round6(sumAmount(clientBookings, 'amount') + sumAmount(clientProjects, 'acceptedAmount'));
  const disputedEscrowBalance = round6(
    sumAmount(clientBookings.filter((b) => b.status === 'disputed'), 'amount') +
    sumAmount(clientProjects.filter((p) => p.status === 'disputed'), 'acceptedAmount')
  );
  // Creator side: payments held for the creator's active bookings, released on client approval.
  const activeCreatorBookings = creatorBookings.filter((b) => b.status !== 'disputed');
  const heldForCreator = round6(activeCreatorBookings.reduce((sum, b) => sum + (parseFloat(b.creatorAmount || b.amount) || 0), 0));
  const disputedIncomingEarnings = round6(creatorBookings.filter((b) => b.status === 'disputed').reduce((sum, b) => sum + (parseFloat(b.creatorAmount || b.amount) || 0), 0));
  // Approved but not yet sent on-chain: still in escrow until it is credited to the creator.
  const uncreditedRows = await require('../models/Settlement').find({ creator: req.user._id, creatorCredited: false, creatorAmount: { $gt: 0 } }).select('creatorAmount').lean().catch(() => []);
  const incomingEarnings = round6(heldForCreator + uncreditedRows.reduce((sum, r) => sum + (Number(r.creatorAmount) || 0), 0));

  // Retrieve existing Switch wallet if provisioned, or initialize once if missing
  let switchWallet = await SwitchWallet.findOne({ user: req.user._id });
  {
    try {
      const userName = req.user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim();
      switchWallet = await switchService.liveWalletRecord(req.user._id, userName);
    } catch (provisionErr) {
      console.warn('[Wallet] Could not auto-provision wallet on GET /:', provisionErr.message);
    }
  }

  // Provider (on-chain) balance is reported for information only. It is NOT written back to the ledger:
  // reading the wallet must never change financial records. (Previously this overwrote wallet.balance
  // with on-chain minus escrow, which could erase ledger-only creator earnings and booking refunds.)
  let switchBalanceInfo = null;
  let isSwitchLive = false;
  let providerStatus = 'unavailable';
  let providerBalance = null;
  let lastUpdated = user.updatedAt ? user.updatedAt.toISOString() : new Date().toISOString();
  let estimatedNetworkFee = null; // only a live Switch quote is ever shown

  if (switchWallet?.switchWalletId) {
    try {
      switchBalanceInfo = await switchService.getWalletBalance(switchWallet.switchWalletId);
      if (switchBalanceInfo) {
        isSwitchLive = Boolean(switchBalanceInfo.isLive);
        providerStatus = switchBalanceInfo.providerStatus || (isSwitchLive ? 'live' : 'unavailable');
        if (switchBalanceInfo.retrievedAt) {
          lastUpdated = switchBalanceInfo.retrievedAt;
        }
        if (isSwitchLive && typeof switchBalanceInfo.balance === 'number') {
          providerBalance = Number(switchBalanceInfo.balance) || 0;
          try {
            const sourceAssetInfo = await switchService.resolveWalletSourceAsset(switchWallet.switchWalletId);
            estimatedNetworkFee = await switchService.getNetworkTransferFee({
              walletId: switchWallet.switchWalletId,
              amount: 1,
              asset: sourceAssetInfo?.asset || 'solana:usdc'
            });
          } catch (feeErr) {
            estimatedNetworkFee = null;
          }
        }
      }
    } catch (swErr) {
      console.warn('[Wallet] Switch balance query error on GET /:', swErr.message);
    }
  }

  // Ledger balances: the source of truth used by every spend/reserve path (booking and project payment,
  // withdrawal reservation, internal transfer). available = balance - reserved for withdrawals; escrow
  // was already debited from balance when paid, so it is not subtracted again.
  const rawBalance = user.wallet?.balance !== undefined && user.wallet?.balance !== null
    ? user.wallet.balance
    : (user.balance || 0);
  const authoritativeBalance = Math.floor((Number(rawBalance) || 0) * 100) / 100;

  const rawPendingWithdrawal = user.wallet?.pendingWithdrawal !== undefined && user.wallet?.pendingWithdrawal !== null
    ? user.wallet.pendingWithdrawal
    : (user.pendingWithdrawal || 0);
  const pendingWithdrawal = Math.ceil((Number(rawPendingWithdrawal) || 0) * 100) / 100;

  const availableBalance = Math.max(0, Math.floor(((Number(rawBalance) || 0) - (Number(rawPendingWithdrawal) || 0)) * 100) / 100);

  // Escrow reconciliation (report only): the ledger's escrow counter vs. the escrow records above.
  const ledgerEscrow = round6(user.wallet?.pendingBalance ?? user.pendingBalance ?? 0);
  const escrowReconciled = Math.abs(ledgerEscrow - escrowBalance) < 0.005;

  const { normalizeCountryCode, getCountryName, getDefaultCurrency, getCountryPaymentCapabilities } = require('../utils/countryUtils');
  const userCountryCode = user.countryCode || normalizeCountryCode(user.location?.country) || 'NG';
  const userCountryName = user.location?.country || getCountryName(userCountryCode);
  const defaultCurrency = getDefaultCurrency(userCountryCode);
  const paymentCapabilities = getCountryPaymentCapabilities(userCountryCode);

  res.json({
    success: true,
    data: {
      wallet: {
        balance: authoritativeBalance,
        usdcBalance: authoritativeBalance,
        pendingBalance: user.pendingBalance || user.wallet?.pendingBalance || 0,
        pendingWithdrawal,
        availableBalance,
        estimatedNetworkFee,
        escrowBalance,
        disputedEscrowBalance,
        incomingEarnings,
        disputedIncomingEarnings,
        escrowReconciled,
        providerBalance,
        balanceSource: 'ledger',
        currency: user.currency || 'USDC',
        solanaAddress: switchWallet?.solanaAddress || null,
        evmAddress: switchWallet?.evmAddress || null,
        switchWalletId: switchWallet?.switchWalletId || null,
        network: 'Solana',
        asset: 'solana:usdc',
        isLive: isSwitchLive,
        providerStatus,
        lastUpdated
      },
      userCountry: {
        countryCode: userCountryCode,
        countryName: userCountryName,
        defaultCurrency
      },
      paymentCapabilities
    }
  });
}));

/**
 * @route   GET /api/wallet/reconcile
 * @desc    Reconciles internal double-entry ledger with stored user balance and reports live Switch balance
 * @access  Private
 */
/**
 * @route   GET /api/wallet/network-fee
 * @desc    The network fee the signed-in user will pay for an action, quoted live from Switch (no fixed or
 *          guessed fee). for=booking&id= | for=project&id= | for=withdrawal&amount= (verification is a flat 1 USDC)
 * @access  Private
 */
router.get('/network-fee', protect, catchAsync(async (req, res) => {
  const settlementService = require('../services/settlementService');
  const kind = String(req.query.for || '');
  const id = String(req.query.id || '');
  const validId = mongoose.Types.ObjectId.isValid(id);
  let amount = 0;
  let transfers = [];

  if (kind === 'booking' && validId) {
    const Booking = require('../models/Booking');
    const b = await Booking.findOne({ _id: id, client: req.user._id, status: 'awaiting_payment' }).select('amount creatorAmount platformFee').lean();
    if (!b) return res.status(404).json({ success: false, error: 'Booking not found' });
    amount = Number(b.amount);
    transfers = [b.creatorAmount, b.platformFee];
  } else if (kind === 'project' && validId) {
    const Project = require('../models/Project');
    const Application = require('../models/Application');
    const pr = await Project.findOne({ _id: id, clientId: req.user._id, status: 'awaiting_payment' }).select('platformCommission').lean();
    const app = pr && await Application.findOne({ projectId: id, status: 'accepted' }).select('proposedBudget').lean();
    if (!pr || !app) return res.status(404).json({ success: false, error: 'Project not found' });
    amount = Number(app.proposedBudget?.amount);
    const fee = (amount * pr.platformCommission) / 100;
    transfers = [amount - fee, fee];
  } else if (kind === 'withdrawal') {
    amount = Number(req.query.amount);
    if (!(amount > 0)) return res.status(400).json({ success: false, error: 'Enter an amount' });
    transfers = [amount];
  } else {
    return res.status(400).json({ success: false, error: 'Unknown fee request' });
  }

  const networkFee = await settlementService.quoteNetworkFee(req.user._id, transfers);
  res.json({ success: true, data: { amount, networkFee, total: Math.round((amount + networkFee) * 1e6) / 1e6, currency: 'USDC' } });
}));

router.get('/reconcile', protect, catchAsync(async (req, res) => {
  // Report only: a GET must not rewrite balances. Correcting a mismatch is a manual, reviewed action.
  const ledgerCalc = await ledgerService.calculateAuthoritativeBalance(req.user._id);
  const storedUser = await User.findById(req.user._id).select('wallet balance');
  const storedRaw = storedUser?.wallet?.balance ?? storedUser?.balance ?? 0;
  const syncResult = {
    totalCredits: ledgerCalc.totalCredits,
    totalDebits: ledgerCalc.totalDebits,
    newBalance: ledgerCalc.calculatedBalance,
    previousBalance: Math.round((Number(storedRaw) || 0) * 100) / 100
  };

  let switchBalance = null;
  let switchWallet = await switchService.liveWalletRecord(req.user._id).catch(() => SwitchWallet.findOne({ user: req.user._id }));
  if (switchWallet?.switchWalletId) {
    try {
      switchBalance = await switchService.getWalletBalance(switchWallet.switchWalletId);
    } catch (swErr) {
      console.warn('[Wallet Reconcile] Failed to fetch Switch wallet balance:', swErr.message);
    }
  }

  const feeRecipient = process.env.FEE_COLLECTION_WALLET;

  res.json({
    success: true,
    data: {
      userId: req.user._id,
      ledger: {
        totalCredits: syncResult.totalCredits,
        totalDebits: syncResult.totalDebits,
        calculatedBalance: syncResult.newBalance,
        storedBalance: syncResult.previousBalance,
        previousStoredBalance: syncResult.previousBalance,
        matchesStoredBalance: Math.abs(syncResult.newBalance - syncResult.previousBalance) < 0.005,
        reconciled: false,
        note: 'Report only. No balances were changed.'
      },
      switch: {
        walletId: switchWallet?.switchWalletId || null,
        solanaAddress: switchWallet?.solanaAddress || null,
        onChainData: switchBalance
      },
      feeConfiguration: {
        developerFeePercent: 1,
        feeCollectionWallet: feeRecipient
      }
    }
  });
}));

/**
 * @route   GET /api/wallet/funding-options
 * @desc    Get dynamic Switch-supported funding corridors (countries, currencies, channels, limits)
 * @access  Private
 */
router.get('/funding-options', protect, catchAsync(async (req, res) => {
  const coverage = await switchService.getCoverage('ONRAMP');

  res.json({
    success: true,
    data: coverage
  });
}));

/**
 * @route   GET /api/wallet/withdraw/options
 * @desc    Get dynamic Switch-supported off-ramp / withdrawal corridors
 * @access  Private
 */
router.get('/withdraw/options', protect, catchAsync(async (req, res) => {
  const coverage = await switchService.getCoverage('OFFRAMP');

  res.json({
    success: true,
    data: coverage
  });
}));

/**
 * @route   GET /api/wallet/capabilities
 * @desc    Get user-specific payment capabilities based on saved signup country and provider permissions
 * @access  Private
 */
router.get('/capabilities', protect, catchAsync(async (req, res) => {
  const { normalizeCountryCode, getCountryPaymentCapabilities, getAllCountriesList } = require('../utils/countryUtils');
  const user = await User.findById(req.user._id).select('countryCode location');
  const userCountryCode = user?.countryCode || normalizeCountryCode(user?.location?.country) || 'NG';
  const capabilities = getCountryPaymentCapabilities(userCountryCode);

  res.json({
    success: true,
    data: {
      userCountry: {
        countryCode: capabilities.countryCode,
        countryName: capabilities.countryName,
        defaultCurrency: capabilities.defaultCurrency
      },
      capabilities,
      countries: getAllCountriesList()
    }
  });
}));

/**
 * @route   GET /api/wallet/countries
 * @desc    Get all recognized countries and their operational payment statuses
 * @access  Private
 */
router.get('/countries', protect, catchAsync(async (req, res) => {
  const { getAllCountriesList } = require('../utils/countryUtils');
  res.json({
    success: true,
    data: getAllCountriesList()
  });
}));

/**
 * @route   GET /api/wallet/institutions
 * @desc    Get list of supported banks/institutions for a country
 * @access  Private
 */
router.get('/institutions', protect, catchAsync(async (req, res) => {
  const { country } = req.query;

  if (!country || typeof country !== 'string' || country.trim().length !== 2) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid 2-letter country code (e.g. ?country=NG)'
    });
  }

  try {
    const institutions = await switchService.getInstitutions({
      country: country.trim().toUpperCase()
    });

    res.json({
      success: true,
      data: institutions
    });
  } catch (instErr) {
    res.status(instErr.status || 400).json({
      success: false,
      error: instErr.message || 'Failed to fetch institutions from Switch'
    });
  }
}));

/**
 * @route   GET /api/wallet/beneficiary-requirements
 * @desc    Get required beneficiary fields for a country, currency, and channel
 * @access  Private
 */
router.get('/beneficiary-requirements', protect, catchAsync(async (req, res) => {
  const { country, currency, channel, type } = req.query;

  if (!country || typeof country !== 'string' || country.trim().length !== 2) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid 2-letter country code'
    });
  }

  if (!currency || typeof currency !== 'string' || currency.trim().length < 2) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid currency code'
    });
  }

  try {
    const requirements = await switchService.getBeneficiaryRequirements({
      country: country.trim().toUpperCase(),
      currency: currency.trim().toUpperCase(),
      channel: channel ? String(channel).trim().toUpperCase() : undefined,
      type: type ? String(type).trim().toUpperCase() : 'INDIVIDUAL'
    });

    res.json({
      success: true,
      data: requirements
    });
  } catch (reqErr) {
    res.status(reqErr.status || 400).json({
      success: false,
      error: reqErr.message || 'Failed to fetch beneficiary requirements from Switch'
    });
  }
}));

/**
 * @route   POST /api/wallet/resolve-account
 * @desc    Resolve / verify beneficiary bank account details before withdrawal
 * @access  Private
 */
router.post('/resolve-account', protect, catchAsync(async (req, res) => {
  const { country, accountNumber, bankCode } = req.body;

  if (!country || typeof country !== 'string' || country.trim().length !== 2) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid 2-letter country code'
    });
  }

  if (!accountNumber || typeof accountNumber !== 'string' || accountNumber.trim().length < 3) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid account number'
    });
  }

  if (!bankCode || typeof bankCode !== 'string' || bankCode.trim().length < 1) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid bank or institution code'
    });
  }

  try {
    const resolution = await switchService.lookupInstitution({
      country: country.trim().toUpperCase(),
      accountNumber: accountNumber ? accountNumber.trim() : undefined,
      bankCode: bankCode ? bankCode.trim() : undefined,
      mobileNetwork: req.body.mobileNetwork ? String(req.body.mobileNetwork).trim() : undefined,
      phoneNumber: req.body.phoneNumber ? String(req.body.phoneNumber).trim() : undefined
    });

    res.json({
      success: true,
      data: resolution
    });
  } catch (resErr) {
    res.status(resErr.status || 400).json({
      success: false,
      error: resErr.message || 'Failed to verify account details with Switch'
    });
  }
}));

/**
 * @route   POST /api/wallet/quote
 * @desc    Get guaranteed on-ramp quote from fiat to USDC on Solana
 * @access  Private
 */
router.post('/quote', protect, catchAsync(async (req, res) => {
  const { amount, channel } = req.body;
  const { normalizeCountryCode, SWITCH_ONRAMP_ACTIVE, getCountryName, getDefaultCurrency } = require('../utils/countryUtils');

  if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid funding amount greater than 0'
    });
  }

  // Derive country from request or fallback to user's saved signup country
  const rawCountry = req.body.country || req.user.countryCode || req.user.location?.country || 'NG';
  const cleanCountry = normalizeCountryCode(rawCountry);

  if (!cleanCountry) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid 2-letter country code'
    });
  }

  if (!SWITCH_ONRAMP_ACTIVE.has(cleanCountry)) {
    return res.status(400).json({
      success: false,
      error: `Local currency deposit is not currently supported for ${getCountryName(cleanCountry)}. Please use Direct Solana USDC funding.`
    });
  }

  const cleanCurrency = req.body.currency ? String(req.body.currency).trim().toUpperCase() : getDefaultCurrency(cleanCountry);

  const devFeeRecipient = process.env.FEE_COLLECTION_WALLET;
  try {
    const quote = await switchService.getOnrampQuote({
      amount: Number(amount),
      country: cleanCountry,
      currency: cleanCurrency,
      channel: channel ? channel.trim().toUpperCase() : undefined,
      developerFee: 1,
      developerRecipient: devFeeRecipient
    });

    res.json({
      success: true,
      data: quote
    });
  } catch (quoteErr) {
    res.status(quoteErr.status || 400).json({
      success: false,
      error: quoteErr.message || 'Failed to fetch quote from Switch'
    });
  }
}));

/**
 * @route   POST /api/wallet/withdraw/quote
 * @desc    Get guaranteed off-ramp quote from USDC on Solana to fiat
 * @access  Private
 */
router.post('/withdraw/quote', protect, catchAsync(async (req, res) => {
  const { amount, channel, exactOutput } = req.body;
  const { normalizeCountryCode, resolveEnvironment, SWITCH_OFFRAMP_SANDBOX_ACTIVE, SWITCH_OFFRAMP_SANDBOX_BLOCKED, getCountryName, getDefaultCurrency } = require('../utils/countryUtils');

  const numAmount = Number(amount);
  if (isNaN(numAmount) || numAmount <= 0) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid withdrawal amount greater than 0'
    });
  }

  const rawCountry = req.body.country || req.user.countryCode || req.user.location?.country || 'NG';
  const cleanCountry = normalizeCountryCode(rawCountry);

  if (!cleanCountry) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid 2-letter country code'
    });
  }

  // Pre-flight environment check
  const currentEnv = resolveEnvironment();
  if (currentEnv === 'sandbox') {
    if (!SWITCH_OFFRAMP_SANDBOX_ACTIVE.has(cleanCountry)) {
      if (SWITCH_OFFRAMP_SANDBOX_BLOCKED.has(cleanCountry)) {
        return res.status(400).json({
          success: false,
          error: `Local currency payout for ${getCountryName(cleanCountry)} is awaiting Switch provider activation in this sandbox environment. Please withdraw via Direct Solana USDC.`
        });
      } else {
        return res.status(400).json({
          success: false,
          error: `Local currency payout is not supported for ${getCountryName(cleanCountry)}. Please withdraw via Direct Solana USDC.`
        });
      }
    }
  }

  const cleanCurrency = req.body.currency ? String(req.body.currency).trim().toUpperCase() : getDefaultCurrency(cleanCountry);

  // Find user's Switch wallet address if available
  const switchWallet = await switchService.liveWalletRecord(req.user._id).catch(() => SwitchWallet.findOne({ user: req.user._id }));

  let networkTransferFee = 0;
  let targetAsset = 'solana:usdc';
  if (switchWallet?.switchWalletId) {
    try {
      const sourceAssetInfo = await switchService.resolveWalletSourceAsset(switchWallet.switchWalletId);
      targetAsset = sourceAssetInfo?.asset || 'solana:usdc';

      networkTransferFee = await switchService.getNetworkTransferFee({
        walletId: switchWallet.switchWalletId,
        amount: numAmount,
        asset: targetAsset
      });

      // Escrow, withdrawals in flight and unsent settlements also sit in this wallet; they are not spendable.
      const liveBal = Number(sourceAssetInfo.balance) - (await require('../services/settlementService').heldOnChain(req.user._id));
      if (typeof liveBal === 'number' && !isNaN(liveBal)) {
        const maxSpendable = Math.max(0, Math.floor((liveBal - networkTransferFee) * 100) / 100);
        if (numAmount > maxSpendable || (numAmount + networkTransferFee > liveBal)) {
          return res.status(400).json({
            success: false,
            error: (await require('../services/settlementService').arrivingNote(req.user._id)) + `Not enough USDC for this withdrawal and its ${networkTransferFee} USDC network fee. You can withdraw up to ${maxSpendable.toFixed(2)} USDC.`
          });
        }
      }
    } catch (checkErr) {
      // A refusal (400) or an unquotable network fee (503) stops the withdrawal; nothing is guessed.
      if (checkErr.isOperational || checkErr.status || checkErr.statusCode) throw checkErr;
      throw Object.assign(new Error("Couldn't check your wallet right now. Try again in a minute."), { status: 503, statusCode: 503, isOperational: true });
    }
  }

  const devFeeRecipient = process.env.FEE_COLLECTION_WALLET;
  try {
    const quote = await switchService.getOfframpQuote({
      amount: numAmount,
      country: cleanCountry,
      currency: cleanCurrency,
      channel: channel ? channel.trim().toUpperCase() : undefined,
      wallet: switchWallet?.solanaAddress || undefined,
      asset: targetAsset,
      exactOutput: Boolean(exactOutput),
      developerFee: 1,
      developerRecipient: devFeeRecipient
    });

    // Always the live Switch quote (the request above fails when it can't be quoted).
    if (switchWallet?.switchWalletId) {
      quote.networkFee = {
        amount: networkTransferFee,
        currency: 'USDC',
        asset: targetAsset
      };
    }

    res.json({
      success: true,
      data: quote
    });
  } catch (quoteErr) {
    res.status(quoteErr.status || 400).json({
      success: false,
      error: quoteErr.message || 'Failed to fetch withdrawal quote from Switch'
    });
  }
}));

/**
 * @route   POST /api/wallet/withdraw/initiate
 * @desc    Initiate off-ramp payout withdrawal via Switch with atomic balance reservation
 * @access  Private
 */
router.post('/withdraw/initiate', protect, catchAsync(async (req, res) => {
  const { amount, country, currency, channel, beneficiary, idempotencyKey, narration, reason } = req.body;

  try {
    const result = await withdrawalService.initiateWithdrawal({
      user: req.user,
      amount,
      country,
      currency,
      channel,
      beneficiary,
      idempotencyKey,
      narration,
      reason
    });

    res.status(201).json(result);
  } catch (err) {
    const statusCode = err.statusCode || err.status || 400;
    return res.status(statusCode).json({
      success: false,
      error: err.message || 'Failed to initiate withdrawal',
      statusCode
    });
  }
}));

/**
 * @route   GET /api/wallet/withdraw/:reference
 * @desc    Get status and details of an off-ramp withdrawal attempt
 * @access  Private
 */
router.get('/withdraw/:reference', protect, catchAsync(async (req, res) => {
  const { reference } = req.params;

  try {
    const data = await withdrawalService.getWithdrawalStatus(reference, req.user._id);
    res.json({
      success: true,
      data
    });
  } catch (err) {
    res.status(err.status || 404).json({
      success: false,
      error: err.message || 'Withdrawal transaction not found'
    });
  }
}));

/**
 * @route   POST /api/wallet/fund/initiate
 * @desc    Initiate fiat on-ramp funding via Switch to USDC on Solana
 * @access  Private
 */
router.post('/fund/initiate', protect, catchAsync(async (req, res) => {
  const { amount, country, currency, channel, idempotencyKey, payer } = req.body;

  const numAmount = Number(amount);
  if (isNaN(numAmount) || numAmount <= 0) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid funding amount greater than 0'
    });
  }

  const rawCountry = req.body.country || req.user.countryCode || req.user.location?.country || 'NG';
  const { normalizeCountryCode, SWITCH_ONRAMP_ACTIVE, getCountryName, getDefaultCurrency } = require('../utils/countryUtils');
  const cleanCountry = normalizeCountryCode(rawCountry);

  if (!cleanCountry) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid 2-letter country code'
    });
  }

  if (!SWITCH_ONRAMP_ACTIVE.has(cleanCountry)) {
    return res.status(400).json({
      success: false,
      error: `Local currency deposit is not currently supported for ${getCountryName(cleanCountry)}. Please use Direct Solana USDC funding.`
    });
  }

  const cleanCurrency = req.body.currency ? String(req.body.currency).trim().toUpperCase() : getDefaultCurrency(cleanCountry);
  const cleanChannel = (channel || 'BANK').trim().toUpperCase();

  // Resolve idempotency key (prevent duplicate submissions / double-click)
  const resolvedKey = idempotencyKey 
    ? String(idempotencyKey).trim()
    : crypto.createHash('sha256').update(`${req.user._id}-${cleanCountry}-${cleanCurrency}-${numAmount}-${Math.floor(Date.now() / (5 * 60 * 1000))}`).digest('hex');

  // Check for duplicate in-flight initiation
  const existingTx = await FundingTransaction.findOne({
    user: req.user._id,
    idempotencyKey: resolvedKey
  });

  if (existingTx) {
    // Ensure an authoritative pending Transaction record exists in the ledger for transaction history
    const existingLedgerTx = await Transaction.findOne({
      user: req.user._id,
      $or: [
        { reference: existingTx.reference },
        { 'metadata.fundingTransactionId': existingTx._id }
      ]
    });

    if (!existingLedgerTx) {
      const timestamp = Date.now().toString(36).toUpperCase();
      const random = crypto.randomBytes(3).toString('hex').toUpperCase();
      const usdcAmt = Number(existingTx.quotedUsdcAmount) || Number(existingTx.fiatAmount);

      await Transaction.create({
        transactionId: `TXN-DEP-${timestamp}-${random}`,
        user: req.user._id,
        type: 'deposit',
        amount: usdcAmt,
        netAmount: usdcAmt,
        currency: 'USDC',
        status: existingTx.status || 'pending',
        reference: existingTx.reference,
        paymentMethod: existingTx.channel === 'MOBILEMONEY' ? 'mobile_money' : 'bank_transfer',
        description: `Deposit: ${existingTx.fiatAmount} ${existingTx.fiatCurrency} -> ${usdcAmt} USDC`,
        blockchainNetwork: 'SOLANA',
        toAddress: existingTx.destinationAddress,
        paymentDetails: {
          accountNumber: existingTx.depositDetails?.accountNumber,
          accountName: existingTx.depositDetails?.accountName,
          bankName: existingTx.depositDetails?.bankName,
          targetCurrency: existingTx.fiatCurrency,
          targetAmount: existingTx.fiatAmount,
          exchangeRate: existingTx.quoteRate,
          reference: existingTx.reference
        },
        metadata: {
          provider: 'switch',
          fundingTransactionId: existingTx._id,
          fiatCurrency: existingTx.fiatCurrency,
          fiatAmount: existingTx.fiatAmount,
          quoteRate: existingTx.quoteRate,
          quotedUsdcAmount: existingTx.quotedUsdcAmount,
          channel: existingTx.channel,
          country: existingTx.country,
          switchReference: existingTx.switchReference
        }
      });
    }

    return res.json({
      success: true,
      message: 'Existing funding transaction returned (idempotency)',
      data: {
        reference: existingTx.reference,
        status: existingTx.status,
        fiatAmount: existingTx.fiatAmount,
        fiatCurrency: existingTx.fiatCurrency,
        quotedUsdcAmount: existingTx.quotedUsdcAmount,
        rate: existingTx.quoteRate,
        channel: existingTx.channel,
        deposit: existingTx.depositDetails
      }
    });
  }

  // 1. Ensure user has an active Switch wallet with Solana address
  // Always the confirmed live wallet: a deposit must never go to an address Switch doesn't hold.
  const userName = req.user.name || `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim();
  const switchWallet = await switchService.liveWalletRecord(req.user._id, userName);

  if (!switchWallet || !switchWallet.solanaAddress) {
    return res.status(500).json({
      success: false,
      error: 'Unable to resolve destination Solana address for funding'
    });
  }

  const devFeeRecipient = process.env.FEE_COLLECTION_WALLET;

  // 2. Fetch fresh quote from Switch to verify live rate & corridor limits
  const quote = await switchService.getOnrampQuote({
    amount: numAmount,
    country: cleanCountry,
    currency: cleanCurrency,
    channel: cleanChannel,
    developerFee: 1,
    developerRecipient: devFeeRecipient
  });

  // 3. Generate unique transaction reference UUID
  const reference = crypto.randomUUID();
  const userFullName = `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || 'MyArteLab User';

  // 4. Initiate on Switch API
  const callbackUrl = process.env.SWITCH_CALLBACK_URL || 'https://app.myartelab.com/webhooks';
  let initiateResult;
  try {
    initiateResult = await switchService.initiateOnramp({
      amount: numAmount,
      country: cleanCountry,
      currency: cleanCurrency,
      channel: cleanChannel,
      reference,
      callbackUrl,
      beneficiary: {
        holder_type: 'INDIVIDUAL',
        holder_name: userFullName,
        wallet_address: switchWallet.solanaAddress
      },
      payer: payer || undefined,
      developerFee: 1,
      developerRecipient: devFeeRecipient
    });
  } catch (initErr) {
    return res.status(initErr.status || 400).json({
      success: false,
      error: initErr.message || 'Failed to initiate funding on Switch'
    });
  }

  const deposit = initiateResult.deposit || {};
  const depositDetails = {
    accountNumber: deposit.account_number || null,
    accountName: deposit.account_name || null,
    bankName: deposit.bank_name || null,
    bankCode: deposit.bank_code || null,
    amount: deposit.amount || numAmount,
    currency: cleanCurrency,
    expiresAt: deposit.expires_at ? new Date(deposit.expires_at) : null,
    instructions: Array.isArray(deposit.note) ? deposit.note : [],
    payer: payer || null
  };

  // 5. Persist FundingTransaction record
  const fundingTx = await FundingTransaction.create({
    user: req.user._id,
    idempotencyKey: resolvedKey,
    reference,
    country: cleanCountry,
    fiatCurrency: cleanCurrency,
    fiatAmount: numAmount,
    channel: cleanChannel,
    destinationAsset: 'solana:usdc',
    destinationNetwork: 'SOLANA',
    destinationAddress: switchWallet.solanaAddress,
    quoteRate: quote.rate,
    quotedUsdcAmount: quote.destination?.amount,
    quoteExpiry: quote.expiry ? new Date(quote.expiry) : null,
    switchStatus: initiateResult.status || 'AWAITING_DEPOSIT',
    status: 'pending',
    depositDetails,
    switchReference: initiateResult.reference || reference,
    isCredited: false,
    metadata: {
      developerFee: 1,
      developerRecipient: devFeeRecipient
    }
  });

  // 6. Create corresponding pending Transaction record so it immediately appears in transaction history
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = crypto.randomBytes(3).toString('hex').toUpperCase();
  const usdcAmt = Number(quote.destination?.amount) || numAmount;

  await Transaction.create({
    transactionId: `TXN-DEP-${timestamp}-${random}`,
    user: req.user._id,
    type: 'deposit',
    amount: usdcAmt,
    netAmount: usdcAmt,
    currency: 'USDC',
    status: 'pending',
    reference,
    paymentMethod: cleanChannel === 'MOBILEMONEY' ? 'mobile_money' : 'bank_transfer',
    description: `Deposit: ${numAmount} ${cleanCurrency} -> ${usdcAmt} USDC`,
    blockchainNetwork: 'SOLANA',
    toAddress: switchWallet.solanaAddress,
    paymentDetails: {
      accountNumber: deposit.accountNumber,
      accountName: deposit.accountName,
      bankName: deposit.bankName,
      targetCurrency: cleanCurrency,
      targetAmount: numAmount,
      exchangeRate: quote.rate,
      reference
    },
    metadata: {
      provider: 'switch',
      fundingTransactionId: fundingTx._id,
      fiatCurrency: cleanCurrency,
      fiatAmount: numAmount,
      quoteRate: quote.rate,
      quotedUsdcAmount: usdcAmt,
      channel: cleanChannel,
      country: cleanCountry,
      switchReference: initiateResult.reference || reference,
      developerFee: 1,
      developerRecipient: devFeeRecipient
    }
  });

  res.status(201).json({
    success: true,
    message: 'Funding initiated successfully',
    data: {
      reference: fundingTx.reference,
      status: fundingTx.status,
      fiatAmount: fundingTx.fiatAmount,
      fiatCurrency: fundingTx.fiatCurrency,
      quotedUsdcAmount: fundingTx.quotedUsdcAmount,
      rate: fundingTx.quoteRate,
      channel: fundingTx.channel,
      deposit: fundingTx.depositDetails
    }
  });
}));

/**
 * @route   GET /api/wallet/fund/:reference
 * @desc    Get status and deposit details of an on-ramp funding attempt
 * @access  Private
 */
router.get('/fund/:reference', protect, catchAsync(async (req, res) => {
  const { reference } = req.params;

  const fundingTx = await FundingTransaction.findOne({
    reference,
    user: req.user._id
  });

  if (!fundingTx) {
    return res.status(404).json({
      success: false,
      error: 'Funding transaction not found'
    });
  }

  // If still pending or processing, poll Switch to sync live status
  if (['pending', 'processing'].includes(fundingTx.status)) {
    try {
      const switchStatusRes = await switchService.getPaymentStatus(fundingTx.reference);
      const switchStatus = switchStatusRes?.status;
      if (switchStatus && switchStatus !== fundingTx.switchStatus) {
        fundingTx.switchStatus = switchStatus;
        if (switchStatus === 'PROCESSING') {
          fundingTx.status = 'processing';
          await Transaction.findOneAndUpdate(
            { reference: fundingTx.reference, user: req.user._id },
            { status: 'processing', processedAt: new Date() }
          );
        }
        if (switchStatus === 'COMPLETED') {
          fundingTx.status = 'completed';
          await fundingTx.save();
          // Phase 5 settlement accounting: Idempotent balance credit
          await ledgerService.creditFundingDeposit(fundingTx);
        } else {
          if (switchStatus === 'FAILED') {
            fundingTx.status = 'failed';
            await Transaction.findOneAndUpdate(
              { reference: fundingTx.reference, user: req.user._id },
              { status: 'failed', failedAt: new Date() }
            );
          }
          if (switchStatus === 'REVERSED') {
            fundingTx.status = 'reversed';
            await Transaction.findOneAndUpdate(
              { reference: fundingTx.reference, user: req.user._id },
              { status: 'failed', failedAt: new Date() }
            );
          }
          await fundingTx.save();
        }
      }
    } catch (pollErr) {
      console.warn(`[Wallet] Could not sync Switch payment status for ${reference}:`, pollErr.message);
    }
  }

  res.json({
    success: true,
    data: {
      reference: fundingTx.reference,
      status: fundingTx.status,
      switchStatus: fundingTx.switchStatus,
      fiatAmount: fundingTx.fiatAmount,
      fiatCurrency: fundingTx.fiatCurrency,
      quotedUsdcAmount: fundingTx.quotedUsdcAmount,
      rate: fundingTx.quoteRate,
      channel: fundingTx.channel,
      deposit: fundingTx.depositDetails,
      createdAt: fundingTx.createdAt,
      updatedAt: fundingTx.updatedAt
    }
  });
}));

/**
 * @route   GET /api/wallet/switch
 * @desc    Get or create user's Switch non-custodial wallet (USDC on Solana)
 * @access  Private
 */
router.get('/switch', protect, catchAsync(async (req, res) => {
  const userName = req.user.name || `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim();
  const wallet = await switchService.getOrCreateUserWallet(req.user._id, userName);

  // Safely attempt to fetch current Switch on-chain balance breakdown
  let switchBalance = null;
  try {
    switchBalance = await switchService.getWalletBalance(wallet.id);
  } catch (err) {
    console.warn(`[Wallet] Could not fetch live Switch balance for ${wallet.id}:`, err.message);
  }

  res.json({
    success: true,
    data: {
      walletId: wallet.id,
      solanaAddress: wallet.solanaAddress,
      evmAddress: wallet.evmAddress,
      addresses: wallet.addresses,
      network: 'Solana',
      asset: 'solana:usdc',
      status: wallet.status,
      isLive: switchBalance?.isLive || false,
      providerStatus: switchBalance?.providerStatus || (switchBalance?.isLive ? 'live' : 'unavailable'),
      switchBalance: switchBalance?.balance || 0,
      switchBalanceUsd: switchBalance?.balance_in_usd || 0,
      breakdown: switchBalance?.breakdown || [],
      retrievedAt: switchBalance?.retrievedAt || new Date().toISOString()
    }
  });
}));

/**
 * @route   GET /api/wallet/rescue/supported-chains
 * @desc    Returns supported blockchains for unsupported token rescue with formatting rules
 * @access  Private
 */
router.get('/rescue/supported-chains', protect, (req, res) => {
  const chains = [
    { id: 'SOLANA', name: 'Solana', format: 'base58', example: 'G2NKvCAfXUSjVrn63VYHoXqN8j79B3cx2nY6tG1fnjAx', isEvm: false },
    { id: 'BASE', name: 'Base', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'ETHEREUM', name: 'Ethereum', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'POLYGON', name: 'Polygon', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'BSC', name: 'BNB Smart Chain (BSC)', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'ARBITRUM', name: 'Arbitrum One', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'OPTIMISM', name: 'Optimism (OP Mainnet)', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'AVALANCHE', name: 'Avalanche C-Chain', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'MONAD', name: 'Monad', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'GNOSIS', name: 'Gnosis', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true },
    { id: 'PLASMA', name: 'Plasma', format: 'hex', example: '0x4357efdfF55c30d68F0D327491Bd810D805749F5', isEvm: true }
  ];

  res.json({
    success: true,
    data: {
      chains,
      note: 'OnSwitch unified balance only aggregates USDC and USDT. All other tokens require rescue to an external destination.'
    }
  });
});

/**
 * @route   POST /api/wallet/rescue
 * @desc    Rescue unsupported tokens sent to user Switch wallet address to an external recipient
 * @access  Private
 */
router.post('/rescue', protect, catchAsync(async (req, res) => {
  const { blockchain, tokenAddress, recipient } = req.body;

  // 1. Resolve user's Switch wallet
  const switchWallet = await switchService.liveWalletRecord(req.user._id).catch(() => SwitchWallet.findOne({ user: req.user._id }));
  if (!switchWallet || !switchWallet.switchWalletId) {
    return res.status(400).json({
      success: false,
      error: 'No active Switch wallet found for your account. Please deposit or generate a wallet first.'
    });
  }

  // 2. Validate Blockchain
  const cleanChain = String(blockchain || '').trim().toUpperCase();
  const validChains = [
    'BASE', 'ETHEREUM', 'SOLANA', 'POLYGON', 'BSC',
    'ARBITRUM', 'OPTIMISM', 'AVALANCHE', 'MONAD', 'GNOSIS', 'PLASMA'
  ];

  if (!validChains.includes(cleanChain)) {
    return res.status(400).json({
      success: false,
      error: `Invalid blockchain '${blockchain}'. Supported chains: ${validChains.join(', ')}`
    });
  }

  // 3. Validate Token Address and Recipient Address Formats
  const cleanToken = String(tokenAddress || '').trim();
  const cleanRecipient = String(recipient || '').trim();

  if (!cleanToken) {
    return res.status(400).json({
      success: false,
      error: 'Token contract or mint address is required'
    });
  }

  if (!cleanRecipient) {
    return res.status(400).json({
      success: false,
      error: 'External destination recipient wallet address is required'
    });
  }

  if (cleanChain === 'SOLANA') {
    const solanaRegex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
    if (!solanaRegex.test(cleanToken)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Solana token mint address format (must be 32-44 Base58 characters)'
      });
    }
    if (!solanaRegex.test(cleanRecipient)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Solana recipient address format (must be 32-44 Base58 characters)'
      });
    }
  } else {
    const evmRegex = /^0x[a-fA-F0-9]{40}$/;
    if (!evmRegex.test(cleanToken)) {
      return res.status(400).json({
        success: false,
        error: `Invalid ${cleanChain} token address format (must be a valid 0x hexadecimal address)`
      });
    }
    if (!evmRegex.test(cleanRecipient)) {
      return res.status(400).json({
        success: false,
        error: `Invalid ${cleanChain} recipient address format (must be a valid 0x hexadecimal address)`
      });
    }
  }

  // 4. Prevent Self-Send: Recipient cannot be the user's own Switch deposit address!
  const userAddresses = [
    switchWallet.solanaAddress,
    switchWallet.evmAddress,
    ...(switchWallet.addresses ? Object.values(switchWallet.addresses.toJSON ? switchWallet.addresses.toJSON() : switchWallet.addresses) : [])
  ].filter(Boolean).map(a => String(a).toLowerCase());

  if (userAddresses.includes(cleanRecipient.toLowerCase())) {
    return res.status(400).json({
      success: false,
      error: 'Destination address cannot be your own Switch deposit address. You must provide an external wallet that you control.'
    });
  }

  // Prevent sending to platform fee collection wallet
  const feeWallet = (process.env.FEE_COLLECTION_WALLET || '').toLowerCase();
  if (feeWallet && cleanRecipient.toLowerCase() === feeWallet) {
    return res.status(400).json({
      success: false,
      error: 'Destination address cannot be the platform fee address.'
    });
  }

  // 5. Rate limiting: Max 5 rescue requests per 5 minutes per user
  const RescueTransaction = require('../models/RescueTransaction');
  const recentRescueCount = await RescueTransaction.countDocuments({
    user: req.user._id,
    createdAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) }
  });

  if (recentRescueCount >= 5) {
    return res.status(429).json({
      success: false,
      error: 'Too many rescue attempts. Please wait 5 minutes before submitting another rescue request.'
    });
  }

  // 6. Create pending audit record
  const rescueRecord = await RescueTransaction.create({
    user: req.user._id,
    walletId: switchWallet.switchWalletId,
    blockchain: cleanChain,
    tokenAddress: cleanToken,
    recipient: cleanRecipient,
    status: 'pending',
    ipAddress: req.ip,
    userAgent: req.headers['user-agent']
  });

  // 7. Invoke official OnSwitch POST /wallet/rescue
  try {
    const providerResult = await switchService.rescueToken({
      walletId: switchWallet.switchWalletId,
      blockchain: cleanChain,
      tokenAddress: cleanToken,
      recipient: cleanRecipient
    });

    rescueRecord.status = 'completed';
    rescueRecord.providerResponse = providerResult;
    if (providerResult?.transaction_hash || providerResult?.txHash || providerResult?.hash) {
      rescueRecord.transactionHash = providerResult.transaction_hash || providerResult.txHash || providerResult.hash;
    }
    await rescueRecord.save();

    res.json({
      success: true,
      message: 'Unsupported token rescue initiated successfully on OnSwitch',
      data: {
        rescueId: rescueRecord._id,
        blockchain: cleanChain,
        tokenAddress: cleanToken,
        recipient: cleanRecipient,
        status: 'completed',
        providerResponse: providerResult
      }
    });
  } catch (rescueErr) {
    rescueRecord.status = 'failed';
    rescueRecord.errorMessage = rescueErr.message;
    rescueRecord.providerResponse = rescueErr.data || null;
    await rescueRecord.save();

    res.status(rescueErr.status || 400).json({
      success: false,
      error: rescueErr.message || 'OnSwitch provider rejected the token rescue request',
      details: rescueErr.data || null
    });
  }
}));

/**
 * @route   GET /api/wallet/rescue/history
 * @desc    Get user's unsupported token rescue history
 * @access  Private
 */
router.get('/rescue/history', protect, catchAsync(async (req, res) => {
  const RescueTransaction = require('../models/RescueTransaction');
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const skip = (page - 1) * limit;

  const [rescues, total] = await Promise.all([
    RescueTransaction.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    RescueTransaction.countDocuments({ user: req.user._id })
  ]);

  res.json({
    success: true,
    data: {
      rescues,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit) || 1,
        totalItems: total,
        itemsPerPage: limit
      }
    }
  });
}));

/**
 * @route   GET /api/wallet/transactions
 * @desc    Get user transaction history
 * @access  Private
 */
router.get('/transactions', protect, catchAsync(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;
  const skip = (page - 1) * limit;

  const totalItems = await Transaction.countDocuments({ user: req.user._id });
  let transactions = await Transaction.getUserTransactions(req.user._id, limit, skip);

  // An earning shows only once it is credited (its on-chain payout was sent). Until then the money is
  // still in escrow, shown as such: never as received.
  transactions = transactions.filter((t) => !(t.type === 'earning' && t.status !== 'completed'));

  // Creators see the money held in escrow for them, as soon as the client pays, until it is credited.
  if (page === 1) {
    const Booking = require('../models/Booking');
    const Settlement = require('../models/Settlement');
    const [held, unsent] = await Promise.all([
      Booking.find({ creator: req.user._id, paymentStatus: 'paid' })
        .select('bookingId serviceTitle creatorAmount currency paidAt escrowWallet.paidAt createdAt status')
        .sort({ createdAt: -1 }).limit(20).lean(),
      Settlement.find({ creator: req.user._id, creatorCredited: false, creatorAmount: { $gt: 0 } })
        .select('kind ref creatorAmount createdAt').sort({ createdAt: -1 }).limit(20).lean()
    ]);
    const released = unsent.length
      ? await Booking.find({ _id: { $in: unsent.filter((u) => u.kind === 'booking').map((u) => u.ref) } }).select('bookingId serviceTitle').lean()
      : [];
    const titleOf = new Map(released.map((b) => [String(b._id), b]));
    const rows = [
      ...held.map((b) => ({
        _id: `escrow-${b._id}`, id: `escrow-${b._id}`, type: 'escrow_incoming',
        amount: b.creatorAmount, networkFee: 0, currency: b.currency || 'USDC',
        status: b.status === 'disputed' ? 'disputed' : 'held',
        description: `In escrow for ${b.serviceTitle}`,
        booking: { _id: b._id, bookingId: b.bookingId, serviceTitle: b.serviceTitle },
        createdAt: b.paidAt || b.escrowWallet?.paidAt || b.createdAt, synthetic: true
      })),
      ...unsent.map((u) => {
        const b = titleOf.get(String(u.ref));
        return {
          _id: `escrow-${u.ref}`, id: `escrow-${u.ref}`, type: 'escrow_incoming',
          amount: u.creatorAmount, networkFee: 0, currency: 'USDC', status: 'approved',
          description: b ? `In escrow for ${b.serviceTitle}` : 'In escrow',
          booking: b ? { _id: b._id, bookingId: b.bookingId, serviceTitle: b.serviceTitle } : undefined,
          createdAt: u.createdAt, synthetic: true
        };
      })
    ];
    if (rows.length) transactions = [...rows, ...transactions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  res.json({
    success: true,
    data: {
      transactions,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(totalItems / limit) || 1,
        totalItems,
        itemsPerPage: limit
      }
    }
  });
}));

/**
 * @route   GET /api/wallet/transactions/:id
 * @desc    Get detailed transaction record with verified ownership, enriched context, and event timeline
 * @access  Private
 */
router.get('/transactions/:id', protect, catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user._id;

  const isObjectId = mongoose.Types.ObjectId.isValid(id);
  const query = {
    user: userId,
    $or: [
      { transactionId: id },
      ...(isObjectId ? [{ _id: id }] : []),
      { reference: id }
    ]
  };

  const tx = await Transaction.findOne(query).populate('booking', 'bookingId serviceTitle').lean();
  if (!tx) {
    return res.status(404).json({
      success: false,
      error: 'Transaction not found'
    });
  }

  // Ensure Booking is registered for safety
  try {
    require('../models/Booking');
  } catch (e) {}

  const enriched = { ...tx };
  const timeline = [];

  const createdAt = tx.createdAt || tx.completedAt || new Date();

  // Milestone 1: Transaction Initiated
  timeline.push({
    title: 'Transaction Initiated',
    description: tx.description || `${tx.type} requested`,
    timestamp: createdAt,
    status: 'completed'
  });

  // 1. Bank Withdrawal / Offramp Enrichment
  if (tx.type === 'withdrawal' || tx.type === 'offramp' || tx.paymentMethod === 'bank_transfer') {
    const wtx = await WithdrawalTransaction.findOne({
      $or: [
        { reference: tx.reference },
        { user: userId, reference: tx.reference }
      ]
    }).lean();

    if (wtx) {
      enriched.beneficiary = {
        bankName: wtx.beneficiary?.bankName || 'Bank Account',
        accountNumberMasked: wtx.beneficiary?.accountNumber
          ? `•••• ${String(wtx.beneficiary.accountNumber).slice(-4)}`
          : null,
        accountName: wtx.beneficiary?.accountName || null
      };
      enriched.destinationAmount = wtx.destinationAmount;
      enriched.destinationCurrency = wtx.destinationCurrency || 'NGN';
      enriched.exchangeRate = wtx.exchangeRate;
      enriched.sourceAsset = wtx.sourceAsset || 'solana:usdc';
      enriched.sourceNetwork = wtx.sourceNetwork || 'SOLANA';
      enriched.switchStatus = wtx.switchStatus;
      enriched.failureReason = wtx.failureReason;

      if (wtx.reservation?.reservedAt) {
        timeline.push({
          title: 'Funds Reserved',
          description: `${tx.amount} USDC held in reservation`,
          timestamp: wtx.reservation.reservedAt,
          status: 'completed'
        });
      }

      if (Array.isArray(wtx.webhookEvents) && wtx.webhookEvents.length > 0) {
        const sortedEvents = [...wtx.webhookEvents].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        for (const ev of sortedEvents) {
          const evStatus = String(ev.status).toUpperCase();
          if (evStatus === 'PROCESSING') {
            const hash = ev.payload?.meta?.hash || ev.payload?.hash;
            timeline.push({
              title: 'Transfer Submitted & Processing',
              description: hash
                ? `Funding transfer broadcast on Solana (${hash.slice(0, 4)}...${hash.slice(-4)})`
                : 'Payout processing via banking partner',
              timestamp: ev.timestamp,
              status: 'completed',
              hash: hash || null
            });
          } else if (evStatus === 'COMPLETED') {
            timeline.push({
              title: 'Withdrawal Completed',
              description: wtx.destinationAmount
                ? `₦${Number(wtx.destinationAmount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} sent to ${wtx.beneficiary?.bankName || 'bank account'}`
                : 'Payout confirmed by banking network',
              timestamp: ev.timestamp,
              status: 'completed'
            });
          } else if (['FAILED', 'REVERSED'].includes(evStatus)) {
            timeline.push({
              title: 'Withdrawal Failed',
              description: wtx.failureReason || ev.payload?.message || 'Transaction could not be completed. Reserved balance restored.',
              timestamp: ev.timestamp,
              status: 'failed'
            });
          }
        }
      }
    }
  }

  // 2. Deposit / On-ramp Enrichment
  if (tx.type === 'deposit' && tx.paymentMethod !== 'solana_direct') {
    const ftx = await FundingTransaction.findOne({
      $or: [
        { reference: tx.reference },
        { user: userId, reference: tx.reference }
      ]
    }).lean();

    if (ftx) {
      enriched.fiatAmount = ftx.amountNgn;
      enriched.fiatCurrency = 'NGN';
      enriched.quotedUsdcAmount = ftx.quotedUsdcAmount;
      enriched.quoteRate = ftx.quoteRate;
      enriched.switchStatus = ftx.switchStatus;

      if (Array.isArray(ftx.webhookEvents) && ftx.webhookEvents.length > 0) {
        const sortedEvents = [...ftx.webhookEvents].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        for (const ev of sortedEvents) {
          const evStatus = String(ev.status).toUpperCase();
          if (evStatus === 'PROCESSING') {
            timeline.push({
              title: 'Payment Detected',
              description: 'Fiat deposit received and converted to USDC',
              timestamp: ev.timestamp,
              status: 'completed'
            });
          } else if (evStatus === 'COMPLETED') {
            timeline.push({
              title: 'Deposit Confirmed & Credited',
              description: `${tx.amount} USDC credited to your wallet balance`,
              timestamp: ev.timestamp,
              status: 'completed'
            });
          }
        }
      }
    }
  }

  // 3. Solana On-Chain Direct Deposit Enrichment
  if (tx.type === 'deposit' && (tx.paymentMethod === 'solana_direct' || tx.blockchainNetwork === 'SOLANA')) {
    const sdep = await SolanaDeposit.findOne({
      $or: [
        { signature: tx.transactionHash },
        { signature: tx.reference },
        { user: userId, signature: tx.transactionHash }
      ]
    }).lean();

    if (sdep) {
      enriched.slot = sdep.slot;
      enriched.blockTime = sdep.blockTime;
      enriched.mint = sdep.mint;
      enriched.fromAddress = sdep.fromAddress;
      enriched.toAddress = sdep.toAddress;
      enriched.confirmationStatus = sdep.confirmationStatus;

      timeline.push({
        title: 'On-Chain Confirmation',
        description: `Verified on Solana (slot ${sdep.slot}) with finalized status`,
        timestamp: sdep.verificationDetails?.verifiedAt || sdep.blockTime || sdep.createdAt,
        status: 'completed',
        hash: sdep.signature
      });

      if (sdep.isCredited) {
        timeline.push({
          title: 'Balance Credited',
          description: `${sdep.amountUsdc || tx.amount} USDC added to spendable balance`,
          timestamp: sdep.creditedAt || tx.completedAt || new Date(),
          status: 'completed'
        });
      }
    }
  }

  // 4. Internal Transfer Enrichment
  if (tx.type === 'transfer_in' || tx.type === 'transfer_out') {
    const isOut = tx.type === 'transfer_out';
    const counterparty = tx.metadata?.counterpartyName || (isOut ? tx.toAddress : tx.fromAddress);
    enriched.counterparty = {
      name: tx.metadata?.counterpartyName || null,
      email: tx.metadata?.counterpartyEmail || null,
      note: tx.metadata?.note || null
    };

    timeline.push({
      title: isOut ? 'Transferred to Counterparty' : 'Received from Counterparty',
      description: isOut
        ? `Sent to ${counterparty || 'recipient'}${tx.metadata?.note ? `: "${tx.metadata.note}"` : ''}`
        : `Received from ${counterparty || 'sender'}${tx.metadata?.note ? `: "${tx.metadata.note}"` : ''}`,
      timestamp: tx.completedAt || tx.createdAt,
      status: 'completed'
    });
  }

  // Ensure a final status milestone is present
  const hasTerminal = timeline.some(t => t.title.toLowerCase().includes('completed') || t.status === 'failed');
  if (!hasTerminal) {
    if (tx.status === 'completed') {
      timeline.push({
        title: 'Transaction Completed',
        description: 'Successfully settled in your wallet ledger',
        timestamp: tx.completedAt || tx.updatedAt || tx.createdAt,
        status: 'completed'
      });
    } else if (tx.status === 'failed' || tx.status === 'cancelled') {
      timeline.push({
        title: tx.status === 'cancelled' ? 'Transaction Cancelled' : 'Transaction Failed',
        description: tx.errorMessage || 'Transaction could not be completed',
        timestamp: tx.failedAt || tx.updatedAt || tx.createdAt,
        status: 'failed'
      });
    } else if (tx.status === 'processing' || tx.status === 'pending') {
      timeline.push({
        title: 'Processing',
        description: 'Transaction is currently awaiting final settlement',
        timestamp: tx.processedAt || tx.updatedAt || tx.createdAt,
        status: 'processing'
      });
    }
  }

  // Attach verified Solscan URL if valid Base58 Solana signature is present
  const sig = enriched.transactionHash || enriched.metadata?.signature || (enriched.blockchainNetwork === 'SOLANA' && tx.reference?.length > 40 ? tx.reference : null);
  if (sig && /^[1-9A-HJ-NP-Za-km-z]{64,128}$/.test(sig)) {
    enriched.solscanUrl = `https://solscan.io/tx/${sig}`;
  }

  enriched.timeline = timeline;

  res.json({
    success: true,
    data: enriched
  });
}));

/**
 * @route   GET /api/wallet/solana/deposit-instructions
 * @desc    Get verified direct Solana USDC deposit instructions and recipient address
 * @access  Private
 */
router.get('/solana/deposit-instructions', protect, catchAsync(async (req, res) => {
  const instructions = await solanaDepositService.getDepositInstructions(req.user._id);
  res.json({
    success: true,
    data: instructions
  });
}));

/**
 * @route   POST /api/wallet/solana/verify-deposit
 * @desc    Verify on-chain Solana USDC transfer server-side and credit balance exactly once
 * @access  Private
 */
router.post('/solana/verify-deposit', protect, catchAsync(async (req, res) => {
  const { signature, mockData } = req.body;

  if (!signature || typeof signature !== 'string' || signature.trim().length < 32) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid Solana transaction signature'
    });
  }

  // Allow mockData only in non-production test/sandbox environments
  const isTestEnv = process.env.NODE_ENV === 'test' || process.env.SOLANA_NETWORK === 'sandbox';
  const simulation = isTestEnv && mockData ? mockData : null;

  try {
    const result = await solanaDepositService.verifyAndCreditDeposit(
      req.user._id,
      signature.trim(),
      simulation
    );

    res.status(result.alreadyCredited ? 200 : 201).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message || 'Failed to verify Solana transaction'
    });
  }
}));

/**
 * @route   GET /api/wallet/solana/deposits
 * @desc    Get user's direct Solana USDC deposit history
 * @access  Private
 */
router.get('/solana/deposits', protect, catchAsync(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;

  const result = await solanaDepositService.getUserDeposits(req.user._id, page, limit);

  res.json({
    success: true,
    data: result
  });
}));

/**
 * @route   POST /api/wallet/withdraw/solana
 * @desc    Direct Solana USDC withdrawal to external user wallet address
 * @access  Private
 */
router.post('/withdraw/solana', protect, catchAsync(async (req, res) => {
  const { amount, solanaAddress } = req.body;
  const numAmount = parseFloat(Number(amount).toFixed(6));

  const minWithdrawal = parseFloat(process.env.MINIMUM_WITHDRAWAL) || 1;
  if (isNaN(numAmount) || numAmount < minWithdrawal) {
    return res.status(400).json({
      success: false,
      error: `Please provide a valid withdrawal amount of at least ${minWithdrawal} USDC`
    });
  }

  const cleanAddress = String(solanaAddress || '').trim();
  if (!cleanAddress || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(cleanAddress)) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid Solana wallet address (32-44 base58 characters)'
    });
  }

  const switchWallet = await switchService.liveWalletRecord(req.user._id).catch(() => SwitchWallet.findOne({ user: req.user._id }));
  let networkTransferFee = 0;

  if (switchWallet?.switchWalletId) {
    try {
      const switchBalanceInfo = await switchService.getWalletBalance(switchWallet.switchWalletId);
      if (switchBalanceInfo?.isLive && typeof switchBalanceInfo.balance === 'number') {
        const liveBal = switchBalanceInfo.balance - (await require('../services/settlementService').heldOnChain(req.user._id));
        networkTransferFee = await switchService.getNetworkTransferFee({
          walletId: switchWallet.switchWalletId,
          amount: numAmount,
          asset: 'solana:usdc'
        });

        const maxSpendable = Math.max(0, Math.floor((liveBal - networkTransferFee) * 100) / 100);
        if (numAmount > maxSpendable || (numAmount + networkTransferFee > liveBal)) {
          return res.status(400).json({
            success: false,
            error: (await require('../services/settlementService').arrivingNote(req.user._id)) + `Not enough USDC for this withdrawal and its ${networkTransferFee} USDC network fee. You can withdraw up to ${maxSpendable.toFixed(2)} USDC.`
          });
        }
      } else {
        return res.status(503).json({ success: false, error: "Couldn't check your wallet right now. Try again in a minute." });
      }
    } catch (checkErr) {
      // A refusal (400) or an unquotable network fee (503) stops the withdrawal; nothing is guessed.
      if (checkErr.isOperational || checkErr.status || checkErr.statusCode) throw checkErr;
      throw Object.assign(new Error("Couldn't check your wallet right now. Try again in a minute."), { status: 503, statusCode: 503, isOperational: true });
    }
  }

  // Pre-flight check: Verify that recipient Solana address has an initialized USDC token account
  try {
    const hasAta = await solanaDepositService.hasUsdcTokenAccount(cleanAddress);
    if (!hasAta) {
      return res.status(400).json({
        success: false,
        error: 'Recipient Solana address does not have an active USDC token account. Please ensure your destination wallet has received USDC at least once to initialize its token account, or withdraw to your bank account.'
      });
    }
  } catch (ataErr) {
    // Non-blocking on network error
  }

  try {
    const solanaWithdrawalService = require('../services/solanaWithdrawalService');
    const idempotencyKey = req.body.idempotencyKey || req.headers['idempotency-key'];
    const { tx, existing, outcomeUnknown } = await solanaWithdrawalService.submit({
      userId: req.user._id,
      amount: numAmount,
      solanaAddress: cleanAddress,
      idempotencyKey,
      switchWallet
    });
    const data = solanaWithdrawalService.toPublic(tx);

    let message;
    if (data.status === 'completed') {
      message = existing ? 'This withdrawal was already confirmed on the Solana network.' : `${numAmount} USDC withdrawal confirmed on the Solana network.`;
    } else if (data.status === 'failed') {
      message = 'This withdrawal failed.';
    } else if (outcomeUnknown) {
      message = 'The transfer was sent to the payment provider but its outcome is not known yet. The amount stays reserved until it is confirmed or fails.';
    } else {
      message = existing
        ? 'This withdrawal was already submitted. The amount stays reserved until the network confirms it.'
        : 'Withdrawal submitted to the Solana network. The amount stays reserved until the network confirms it.';
    }

    res.status(existing ? 200 : 201).json({ success: true, message, data });
  } catch (err) {
    const statusCode = err.statusCode || err.status || 400;
    return res.status(statusCode).json({
      success: false,
      error: err.message || 'Failed to process Solana withdrawal',
      statusCode
    });
  }
}));

/**
 * @route   GET /api/wallet/withdraw/solana/:reference
 * @desc    Current status of a direct Solana withdrawal; checks the network and settles/fails it if final
 * @access  Private
 */
router.get('/withdraw/solana/:reference', protect, catchAsync(async (req, res) => {
  const solanaWithdrawalService = require('../services/solanaWithdrawalService');
  const tx = await Transaction.findOne({
    user: req.user._id,
    reference: String(req.params.reference),
    type: 'withdrawal',
    'metadata.provider': 'switch_wallet'
  });
  if (!tx) {
    return res.status(404).json({ success: false, error: 'Withdrawal not found' });
  }
  let current = tx;
  try {
    current = (await solanaWithdrawalService.confirm(tx)).tx || tx;
  } catch (err) {
    console.warn(`[Wallet] Solana withdrawal status check failed for ${tx.reference}: ${err.message}`);
  }
  res.json({ success: true, data: solanaWithdrawalService.toPublic(current) });
}));

/**
 * @route   POST /api/wallet/transfer
 * @desc    Atomic internal wallet-to-wallet transfer between MyArteLab users
 * @access  Private
 */
// Person-to-person sends are switched off: they only moved ledger balances while the USDC stayed in the
// sender's wallet, and the app does not offer them.
router.post('/transfer', protect, (req, res) => {
  res.status(410).json({ success: false, error: 'Sending to another user is not available.' });
});

module.exports = router;
