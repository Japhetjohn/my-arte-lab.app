const rateLimit = require('express-rate-limit');
const { RATE_LIMITS } = require('../utils/constants');

const authLimiter = rateLimit({
  windowMs: RATE_LIMITS.AUTH.WINDOW_MS,
  max: RATE_LIMITS.AUTH.MAX_REQUESTS,
  message: 'Too many authentication attempts from this IP, please try again after 15 minutes',
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: RATE_LIMITS.AUTH.SKIP_SUCCESSFUL,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'Too many authentication attempts. Please try again later.',
      retryAfter: Math.ceil(RATE_LIMITS.AUTH.WINDOW_MS / 1000 / 60)
    });
  }
});

const passwordResetLimiter = rateLimit({
  windowMs: RATE_LIMITS.PASSWORD_RESET.WINDOW_MS,
  max: RATE_LIMITS.PASSWORD_RESET.MAX_REQUESTS,
  message: 'Too many password reset attempts, please try again after 1 hour',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.body.email || req.ip;
  },
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'Too many password reset requests. Please try again later.',
      retryAfter: 60
    });
  }
});

function signedInUserId(req) {
  if (req.user?._id) return String(req.user._id);
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    return String(require('../utils/jwtUtils').verifyToken(header.slice(7)).id || '') || null;
  } catch {
    return null;
  }
}

// Per signed-in person (mobile carriers put many people behind one IP); per IP when signed out.
const apiLimiter = rateLimit({
  windowMs: RATE_LIMITS.API.WINDOW_MS,
  max: (req) => (signedInUserId(req) ? RATE_LIMITS.API.MAX_REQUESTS : RATE_LIMITS.API.MAX_REQUESTS * 2),
  keyGenerator: (req) => signedInUserId(req) || req.ip,
  message: 'Too many requests from this IP, please try again later',
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'Rate limit exceeded. Please try again later.',
      retryAfter: Math.ceil(RATE_LIMITS.API.WINDOW_MS / 1000 / 60)
    });
  }
});

const webhookLimiter = rateLimit({
  windowMs: RATE_LIMITS.WEBHOOK.WINDOW_MS,
  max: RATE_LIMITS.WEBHOOK.MAX_REQUESTS,
  message: 'Too many webhook requests, please try again later',
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    return req.webhookVerified === true;
  },
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'Webhook rate limit exceeded'
    });
  }
});

const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // Very restrictive - 20 requests per 15 minutes
  message: 'Too many admin requests from this IP',
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    // Use API key + IP for more granular tracking
    const apiKey = req.headers['x-admin-api-key'] || 'unknown';
    return `${req.ip}-${apiKey.substring(0, 8)}`;
  },
  handler: (req, res) => {
    console.warn(`[SECURITY] Admin rate limit exceeded from IP: ${req.ip}`);
    res.status(429).json({
      success: false,
      error: 'Admin rate limit exceeded. Please try again later.',
      retryAfter: 15
    });
  }
});

/**
 * Per-person limit for sensitive or heavy actions (money, uploads). Keyed by the signed-in user, so people
 * sharing one network (office, mobile carrier) do not block each other; falls back to the IP.
 */
const perUserLimiter = (name, windowMs, max, error = 'Too many requests. Please wait a moment and try again.') => rateLimit({
  windowMs,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${name}:${signedInUserId(req) || req.ip}`,
  handler: (req, res) => {
    res.status(429).json({ success: false, error, retryAfter: Math.ceil(windowMs / 1000) });
  }
});

// Money actions: paying, releasing, refunding, withdrawing, sending.
const moneyLimiter = perUserLimiter('money', 10 * 60 * 1000, 20, 'Too many payment actions. Please wait a few minutes.');
// Price checks and account lookups call the payment provider.
const quoteLimiter = perUserLimiter('quote', 10 * 60 * 1000, 60, 'Too many requests. Please wait a moment.');
// Posting, booking, applying, messaging: generous for people, tight for spam bots.
const createLimiter = perUserLimiter('create', 60 * 60 * 1000, 60, 'You are doing that a lot. Please try again later.');
const chatLimiter = perUserLimiter('chat', 60 * 1000, 40, 'Slow down a little.');

module.exports = {
  perUserLimiter,
  moneyLimiter,
  quoteLimiter,
  createLimiter,
  chatLimiter,
  authLimiter,
  passwordResetLimiter,
  apiLimiter,
  webhookLimiter,
  adminLimiter
};
