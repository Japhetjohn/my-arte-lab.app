/**
 * Admin emails are switched off: sign-ups, bookings, payments and disputes are tracked in the
 * analytics dashboard (/analystics) instead. Callers keep working; nothing is sent.
 */
const skipped = async () => ({ skipped: true, reason: 'tracked in the analytics dashboard' });

module.exports = {
  notifyNewUserRegistration: skipped,
  notifyNewBooking: skipped,
  notifyPaymentReceived: skipped,
  notifyNewDispute: skipped
};
