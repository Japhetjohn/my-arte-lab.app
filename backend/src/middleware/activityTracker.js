const User = require('../models/User');

/**
 * Mark user as active manually
 * Use this for specific actions like logging in, booking, etc.
 */
const markActive = async (userId) => {
  try {
    await User.findByIdAndUpdate(userId, { lastActive: new Date() });
  } catch (error) {
    console.error('[ActivityTracker] markActive error:', error.message);
  }
};

module.exports = { markActive };
