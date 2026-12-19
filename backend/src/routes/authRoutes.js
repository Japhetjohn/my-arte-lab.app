const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const {
  validateRegister,
  validateLogin,
  validateProfileUpdate,
  handleValidationErrors
} = require('../middleware/validation');
const { authLimiter } = require('../config/rateLimiting');

// Brute-force limit on the endpoints that take a password, code or email. Signed-in calls (/me,
// onboarding, profile) are not counted, so an expired session or a form mistake cannot lock anyone out.
const CREDENTIAL_PATHS = new Set(['/register', '/login', '/forgot-password', '/verify-reset-code', '/reset-password', '/verify-email', '/resend-verification', '/google']);
router.use((req, res, next) => (CREDENTIAL_PATHS.has(req.path) ? authLimiter(req, res, next) : next()));

router.post('/register', validateRegister, handleValidationErrors, authController.register);
router.post('/login', validateLogin, handleValidationErrors, authController.login);
router.post('/forgot-password', authController.forgotPassword);
router.post('/verify-reset-code', authController.verifyResetCode);
router.post('/reset-password', authController.resetPassword);
router.post('/verify-email', authController.verifyEmail);
router.post('/resend-verification', authController.resendVerification);

// Google OAuth routes
router.post('/google', authController.googleAuth);
router.get('/google/url', authController.getGoogleAuthUrl);

router.use(protect);

router.post('/complete-onboarding', authController.completeOnboarding);
router.get('/me', authController.getMe);
router.post('/ping', authController.pingActivity);
router.post('/logout', authController.logout);
router.put('/update-password', authController.updatePassword);
router.put('/update-profile', validateProfileUpdate, handleValidationErrors, authController.updateProfile);
router.delete('/delete-account', authController.deleteAccount);

// Two-Factor Authentication routes
router.post('/2fa/setup', authController.setup2FA);
router.post('/2fa/enable', authController.enable2FA);
router.post('/2fa/disable', authController.disable2FA);
router.get('/2fa/status', authController.get2FAStatus);
router.post('/2fa/regenerate-backup-codes', authController.regenerateBackupCodes);

module.exports = router;
