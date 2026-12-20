const mongoose = require('mongoose');

/**
 * Server errors, grouped: the same error on the same route is one row with a count.
 * Shown in the analytics dashboard instead of being emailed. Rows expire 30 days after they last happened.
 */
const errorLogSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  message: { type: String, default: '' },
  name: String,
  statusCode: Number,
  method: String,
  path: String,
  stack: String,
  lastUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  count: { type: Number, default: 0 },
  firstAt: { type: Date, default: Date.now },
  lastAt: { type: Date, default: Date.now }
});

errorLogSchema.index({ lastAt: -1 });
errorLogSchema.index({ lastAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.models.ErrorLog || mongoose.model('ErrorLog', errorLogSchema);
