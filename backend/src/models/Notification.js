const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },

  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },

  type: {
    type: String,
    enum: [
      'booking_request',
      'booking_accepted',
      'booking_rejected',
      'booking_completed',
      'booking_cancelled',
      'payment_received',
      'payment_deducted',
      'payment_failed',
      'deposit_credited',
      'withdrawal_completed',
      'withdrawal_failed',
      'counter_proposal',
      'insufficient_balance',
      'message',
      'system',
      'unsupported_token_detected',
      'work_delivered',
      // Social post interactions
      'post_like',
      'post_comment',
      'post_reply',
      'post_repost',
      'post_quote',
      'post_mention',
      'comment_mention',
      'comment_like',
      'review_received',
      // Project notifications
      'project_created',
      'project_application_received',
      'project_application_accepted',
      'project_application_rejected',
      'project_started',
      'project_completed',
      'project_cancelled',
      'project_delivered',
      'project_message',
      // Support tickets
      'support_reply'
    ],
    required: true
  },

  title: {
    type: String,
    required: true
  },

  message: {
    type: String,
    required: true
  },

  link: {
    type: String
  },

  booking: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Booking'
  },

  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Project'
  },

  metadata: {
    type: mongoose.Schema.Types.Mixed
  },

  read: {
    type: Boolean,
    default: false,
    index: true
  },

  readAt: {
    type: Date
  }
}, {
  timestamps: true
});

notificationSchema.index({ recipient: 1, read: 1, createdAt: -1 });

// Every new notification also goes to the person's devices as a push (when they turned it on).
notificationSchema.pre('save', function (next) {
  this.$locals.wasNew = this.isNew;
  next();
});
notificationSchema.post('save', function (doc) {
  if (!doc.$locals.wasNew) return;
  require('../services/pushService').notify(doc.recipient, {
    title: doc.title,
    body: doc.message,
    url: doc.link || '/notifications',
    tag: `n-${doc._id}`
  });
});

notificationSchema.methods.markAsRead = async function () {
  if (!this.read) {
    this.read = true;
    this.readAt = new Date();
    await this.save();
  }
  return this;
};

notificationSchema.statics.createNotification = async function (data) {
  try {
    const notification = await this.create(data);
    return notification;
  } catch (error) {
    console.error('Failed to create notification:', error);
    return null;
  }
};

notificationSchema.statics.markAllAsRead = async function (userId) {
  return this.updateMany(
    { recipient: userId, read: false },
    { $set: { read: true, readAt: new Date() } }
  );
};

notificationSchema.statics.getUnreadCount = async function (userId) {
  return this.countDocuments({ recipient: userId, read: false });
};

module.exports = mongoose.model('Notification', notificationSchema);
