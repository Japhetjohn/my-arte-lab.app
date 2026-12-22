const mongoose = require('mongoose');

/**
 * A verified badge given from the dashboard (giveaway months or a permanent team badge).
 * When its start arrives it becomes the user's verificationSubscription; `previous` keeps the
 * subscription the user had before, so cancelling puts it back.
 */
const badgeGrantSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['giveaway', 'team'], required: true },
    months: { type: Number, min: 1, max: 12 }, // empty for a permanent badge
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    permanent: { type: Boolean, default: false },
    note: { type: String, trim: true, maxlength: 200 },
    grantedBy: { type: String, required: true },
    appliedAt: Date, // when it was put on the user's badge (at the start of its month)
    cancelledAt: Date,
    cancelledBy: String,
    previous: {
      active: Boolean,
      source: String,
      subscribedAt: Date,
      expiresAt: Date,
      lastRenewalAt: Date,
      autoRenew: Boolean
    }
  },
  { timestamps: true }
);

badgeGrantSchema.methods.statusAt = function statusAt(now = new Date()) {
  if (this.cancelledAt) return 'cancelled';
  if (this.startsAt > now) return 'scheduled';
  if (this.endsAt <= now) return 'ended';
  return 'active';
};

module.exports = mongoose.model('BadgeGrant', badgeGrantSchema);
