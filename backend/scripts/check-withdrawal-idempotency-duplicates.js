/**
 * READ-ONLY. Lists WithdrawalTransaction rows that share the same (user, idempotencyKey), which would
 * prevent the unique index `uniq_user_idempotencyKey` from being built, and reports whether that index
 * exists. It never modifies, deletes or merges records: resolving duplicates is a manual decision.
 *
 * Usage: MONGODB_URI=... node scripts/check-withdrawal-idempotency-duplicates.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
  }
  await mongoose.connect(uri, { autoIndex: false });
  const col = mongoose.connection.db.collection('withdrawaltransactions');

  const dupes = await col.aggregate([
    { $match: { idempotencyKey: { $type: 'string' } } },
    { $group: { _id: { user: '$user', key: '$idempotencyKey' }, count: { $sum: 1 }, refs: { $push: { reference: '$reference', status: '$status', amountUsdc: '$amountUsdc', createdAt: '$createdAt' } } } },
    { $match: { count: { $gt: 1 } } }
  ]).toArray();

  const indexes = await col.indexes().catch(() => []);
  const hasIndex = indexes.some((i) => i.name === 'uniq_user_idempotencyKey');

  console.log(`Unique index uniq_user_idempotencyKey present: ${hasIndex}`);
  console.log(`Duplicate (user, idempotencyKey) groups: ${dupes.length}`);
  for (const d of dupes) {
    console.log(JSON.stringify(d));
  }
  await mongoose.disconnect();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
