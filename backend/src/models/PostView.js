const mongoose = require('mongoose');

/**
 * One row per person per post: a post's view count is the number of different people who saw it.
 * viewerKey is "u:<userId>" for signed-in people, or "d:<hash>" for a signed-out device.
 * ipHash is a keyed hash (never the raw address); it only caps how many signed-out
 * devices one network can add to a post.
 */
const postViewSchema = new mongoose.Schema({
  post: { type: mongoose.Schema.Types.ObjectId, required: true },
  viewerKey: { type: String, required: true },
  ipHash: { type: String, default: null },
  createdAt: { type: Date, default: Date.now }
}, { versionKey: false });

postViewSchema.index({ post: 1, viewerKey: 1 }, { unique: true });
postViewSchema.index({ post: 1, ipHash: 1 });

module.exports = mongoose.models.PostView || mongoose.model('PostView', postViewSchema);
