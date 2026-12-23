const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const verificationService = require('../services/verificationService');
const { successResponse } = require('../utils/apiResponse');
const { catchAsync } = require('../utils/errorHandler');

// Subscribe to verification badge ($1/month)
router.post('/subscribe', protect, catchAsync(async (req, res) => {
  const plan = typeof req.body?.plan === 'string' ? req.body.plan : 'monthly';
  const result = await verificationService.subscribe(req.user._id, { plan });
  successResponse(res, 200, result.message, {
    expiresAt: result.expiresAt,
    plan: result.plan,
    price: result.price,
    autoRenew: result.autoRenew,
    balance: result.balance
  });
}));

// Cancel verification subscription
router.delete('/cancel', protect, catchAsync(async (req, res) => {
  const result = await verificationService.cancel(req.user._id);
  successResponse(res, 200, result.message, result);
}));

// Turn auto-renew on or off (off keeps the badge until its end date)
router.post('/auto-renew', protect, catchAsync(async (req, res) => {
  const result = await verificationService.setAutoRenew(req.user._id, req.body?.on === true);
  successResponse(res, 200, result.message, result);
}));

// Choose the plan for the next renewal (nothing is charged now)
router.post('/plan', protect, catchAsync(async (req, res) => {
  const result = await verificationService.setPlan(req.user._id, String(req.body?.plan || ''));
  successResponse(res, 200, result.message, result);
}));

// Get verification status
router.get('/status', protect, catchAsync(async (req, res) => {
  const status = await verificationService.getStatus(req.user._id);
  successResponse(res, 200, 'Verification status retrieved', status);
}));

module.exports = router;
