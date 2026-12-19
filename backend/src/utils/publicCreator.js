/**
 * Public creator serialization.
 *
 * Creator endpoints are readable without authentication, so they must only ever return an
 * explicit allow-list of fields. Raw user documents (including legacy fields that are not in the
 * Mongoose schema, such as old wallet key material) must never be spread into a public response.
 */

const PUBLIC_CREATOR_FIELDS = [
  '_id', 'id', 'firstName', 'lastName', 'name', 'username', 'seoSlug',
  'avatar', 'coverImage', 'bio', 'category', 'categories', 'skills',
  'rating', 'reviewCount', 'completedBookings', 'startingPrice', 'priceRange',
  'portfolio', 'services', 'postsCount', 'availability', 'responseTime',
  'isVerified', 'isFounder', 'badges', 'profileCompletion',
  'role', 'isActive', 'createdAt', 'lastActive',
  'socialLinks', 'website', 'languages', 'experience',
  // ranking metadata computed by the API itself
  '_profileScore', '_activityScore', '_trendScore', '_distance', '_matchScore', 'trendScore', 'activityScore', 'profileScore', 'totalScore', 'distance', 'score',
];

const pick = (obj, keys) =>
  keys.reduce((out, k) => {
    if (obj && obj[k] !== undefined) out[k] = obj[k];
    return out;
  }, {});

/** Allow-listed, safe-to-publish view of a creator (plain object or mongoose document). */
function toPublicCreator(creator) {
  if (!creator) return creator;
  const src = typeof creator.toObject === 'function' ? creator.toObject() : creator;
  const out = pick(src, PUBLIC_CREATOR_FIELDS);

  if (out._id && !out.id) out.id = out._id.toString();
  if (src.location) out.location = pick(src.location, ['localArea', 'city', 'state', 'country']);
  if (src.verificationSubscription) {
    out.verificationSubscription = pick(src.verificationSubscription, ['active', 'expiresAt', 'lifetime']);
  }
  // Service posts: keep content and counts, drop per-viewer impression logs.
  if (Array.isArray(src.services)) {
    out.services = src.services.map((s) => {
      const plain = s && typeof s.toObject === 'function' ? s.toObject() : s;
      if (!plain || typeof plain !== 'object') return plain;
      const { impressions, ...rest } = plain;
      return rest;
    });
  }
  return out;
}

/** Wallet key material that must never leave the server, even to the account owner. */
const WALLET_SECRET_KEYS = ['tsaraMnemonic', 'tsaraEncryptedPrivateKey', 'mnemonic', 'privateKey', 'encryptedPrivateKey', 'seed', 'seedPhrase'];

function stripWalletSecrets(obj) {
  if (obj && obj.wallet && typeof obj.wallet === 'object') {
    WALLET_SECRET_KEYS.forEach((k) => {
      delete obj.wallet[k];
    });
  }
  return obj;
}

module.exports = { toPublicCreator, stripWalletSecrets, PUBLIC_CREATOR_FIELDS };
