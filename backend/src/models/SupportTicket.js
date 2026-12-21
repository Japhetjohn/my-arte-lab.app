const crypto = require('crypto');
const mongoose = require('mongoose');

/**
 * A support ticket: one issue from one user, with its own reference (MAL-XXXXXX), a status, a priority,
 * a thread between the user and MyArteLab Support, internal notes only the team sees, and feedback once it is resolved.
 */
const CATEGORIES = ['account', 'payments', 'wallet', 'bookings', 'opportunities', 'verification', 'technical', 'safety', 'other'];
const STATUSES = ['open', 'in_progress', 'awaiting_user', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

const messageSchema = new mongoose.Schema(
  {
    author: { type: String, enum: ['user', 'support', 'system'], required: true },
    internal: { type: Boolean, default: false },
    body: { type: String, required: true, maxlength: 5000 },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const supportTicketSchema = new mongoose.Schema(
  {
    ticketId: { type: String, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subject: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: CATEGORIES, required: true },
    reference: { type: String, trim: true, maxlength: 60 },
    status: { type: String, enum: STATUSES, default: 'open', index: true },
    priority: { type: String, enum: PRIORITIES, default: 'normal', index: true },
    messages: [messageSchema],
    userUnread: { type: Boolean, default: false },
    supportUnread: { type: Boolean, default: true, index: true },
    lastMessageAt: { type: Date, default: Date.now, index: true },
    firstResponseAt: Date,
    resolvedAt: Date,
    closedAt: Date,
    feedback: {
      rating: { type: Number, min: 1, max: 5 },
      comment: { type: String, maxlength: 1000 },
      at: Date
    }
  },
  { timestamps: true }
);

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newTicketId() {
  const bytes = crypto.randomBytes(6);
  return 'MAL-' + Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

supportTicketSchema.pre('validate', async function assignId(next) {
  if (this.ticketId) return next();
  for (let i = 0; i < 5; i += 1) {
    const id = newTicketId();
    // eslint-disable-next-line no-await-in-loop
    if (!(await this.constructor.exists({ ticketId: id }))) {
      this.ticketId = id;
      return next();
    }
  }
  return next(new Error('Could not assign a ticket number'));
});

/** What the user may see: no internal notes. */
supportTicketSchema.methods.toUserJSON = function toUserJSON() {
  return {
    ticketId: this.ticketId,
    subject: this.subject,
    category: this.category,
    reference: this.reference || '',
    status: this.status,
    unread: this.userUnread,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
    lastMessageAt: this.lastMessageAt,
    resolvedAt: this.resolvedAt,
    closedAt: this.closedAt,
    feedback: this.feedback?.rating ? { rating: this.feedback.rating, comment: this.feedback.comment || '', at: this.feedback.at } : null,
    messages: (this.messages || []).filter((m) => !m.internal).map((m) => ({ id: m._id, author: m.author, body: m.body, createdAt: m.createdAt }))
  };
};

const SupportTicket = mongoose.model('SupportTicket', supportTicketSchema);
SupportTicket.CATEGORIES = CATEGORIES;
SupportTicket.STATUSES = STATUSES;
SupportTicket.PRIORITIES = PRIORITIES;
module.exports = SupportTicket;
