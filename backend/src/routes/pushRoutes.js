/**
 * Push notification devices. Mounted at /api/push.
 */
const express = require('express');
const { protect } = require('../middleware/auth');
const { catchAsync } = require('../utils/errorHandler');
const push = require('../services/pushService');

const router = express.Router();

// The public key browsers need to subscribe. null when push is not set up.
router.get('/key', (req, res) => {
  res.json({ success: true, data: { publicKey: push.publicKey() } });
});

router.post('/subscribe', protect, catchAsync(async (req, res) => {
  if (!push.isConfigured()) return res.status(503).json({ success: false, error: 'Push notifications are not available right now.' });
  const doc = await push.subscribe(req.user._id, req.body && req.body.subscription, req.get('user-agent'));
  if (!doc) return res.status(400).json({ success: false, error: 'Invalid subscription.' });
  res.json({ success: true, data: { on: true } });
}));

router.post('/unsubscribe', protect, catchAsync(async (req, res) => {
  await push.unsubscribe(req.user._id, req.body && req.body.endpoint);
  res.json({ success: true, data: { on: false } });
}));

module.exports = router;
