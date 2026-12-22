const mongoose = require('mongoose');

// A plain reshare of a post (a quote is a post of its own, with services.quoteOf).
const repostSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  post: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

repostSchema.index({ user: 1, post: 1 }, { unique: true });
repostSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Repost', repostSchema);
