// A post holds up to 10 photos and videos.
const MAX_POST_MEDIA = 10;
function isOwnUpload(url) {
  if (typeof url !== 'string' || !url.trim() || url.length > 500) return false;
  try {
    const u = new URL(url.trim(), 'https://app.myartelab.com');
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.pathname.startsWith('/uploads/') && !u.pathname.includes('..');
  } catch {
    return false;
  }
}

const mongoose = require('mongoose');
const crypto = require('crypto');
const User = require('../models/User');
const PostView = require('../models/PostView');
const Notification = require('../models/Notification');
const Repost = require('../models/Repost');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { ErrorHandler, catchAsync } = require('../utils/errorHandler');
const { uploadServiceImage } = require('../services/uploadService');
const { isUserVerified, isFounder } = require('../utils/verificationHelper');

/**
 * Fair Feed Algorithm:
 * Balances recency, normalized engagement, creator diversity, and exploration opportunities.
 */
function calculatePostScore({ post, tab, userBlockedIds, targetCategory }) {
  const now = Date.now();
  // A repost ranks from when it was reposted.
  const createdAtMs = new Date(post.rankAt || post.createdAt).getTime();
  const ageHours = Math.max(0, (now - createdAtMs) / (1000 * 60 * 60));

  // Pure chronological ordering for 'latest'
  if (tab === 'latest') {
    return createdAtMs;
  }

  // 1. Recency Score (Exponential half-life decay of ~48 hours)
  const recencyScore = Math.exp(-ageHours / 48);

  // 2. Normalized Engagement (prevents early viral dominance)
  const likes = post.likesCount || 0;
  const comments = post.commentsCount || 0;
  const impressions = post.impressionsCount || 0;
  const rawEngagement = (likes * 1.5) + (comments * 2.5);
  // Wilson-inspired normalized ratio smoothed by impressions
  const normalizedRatio = rawEngagement / Math.pow(impressions + 3, 0.65);
  const engagementScore = 1 - Math.exp(-normalizedRatio / 3);

  // 3. Exploration & Fairness Bonus for Underexposed Creators
  // Grants a discovery boost to items with lower total exposure
  const explorationBonus = impressions < 25 ? 0.35 * Math.max(0, 1 - (impressions / 25)) : 0;

  // 4. Category affinity boost if filtering or matching viewer category
  let categoryBoost = 0;
  if (targetCategory && targetCategory !== 'All') {
    const creatorCategories = post.creator.categories || [];
    const hasCategory = creatorCategories.some(c => new RegExp(targetCategory, 'i').test(c));
    if (hasCategory) categoryBoost = 0.25;
  }

  // 5. Compute Final Composite Score
  if (tab === 'trending') {
    // Trending balances engagement velocity with recency
    const velocity = (likes * 2 + comments * 3) / Math.max(1, Math.pow(ageHours + 2, 1.25));
    return (0.65 * velocity) + (0.25 * recencyScore) + (0.10 * explorationBonus);
  }

  // Default 'for-you': 40% recency + 35% normalized engagement + 25% exploration/fairness
  return (0.40 * recencyScore) + (0.35 * engagementScore) + (0.25 * explorationBonus) + categoryBoost;
}

/**
 * Creator-exposure balancing (keeps ranking order, only re-orders to spread creators):
 * 1. Prefers a different creator from the previous post; never 3 in a row unless nothing else is left.
 * 2. Caps a single creator's share of page 1: at most 2 posts when >= 6 creators exist
 *    (max(2, 25%) when 4-5 exist), so a few prolific accounts cannot fill the first screen.
 * 3. When every remaining candidate is constrained, relaxes the rules and takes the best-scored post.
 */
function balanceCreatorExposure(rankedPosts, limitNum, needed = rankedPosts.length) {
  if (rankedPosts.length <= 1) return rankedPosts;

  const distinctCreators = new Set(rankedPosts.map(p => p.creator._id.toString()));
  const maxCreatorShare =
    distinctCreators.size >= 6 ? 2
      : distinctCreators.size >= 4 ? Math.max(2, Math.floor(limitNum * 0.25))
        : limitNum;

  const balanced = [];
  const creatorCounts = new Map();
  const remaining = [...rankedPosts];

  const pick = (allowRepeatOfLast) => {
    const last1 = balanced.length > 0 ? balanced[balanced.length - 1].creator._id.toString() : null;
    const last2 = balanced.length > 1 ? balanced[balanced.length - 2].creator._id.toString() : null;
    for (let i = 0; i < remaining.length; i++) {
      const cId = remaining[i].creator._id.toString();
      const exceedsFirstPageShare = balanced.length < limitNum && (creatorCounts.get(cId) || 0) >= maxCreatorShare;
      if (exceedsFirstPageShare) continue;
      if (cId === last1 && (!allowRepeatOfLast || cId === last2)) continue;
      return i;
    }
    return -1;
  };

  // Posts are chosen one after another, so stopping once the asked-for page is filled gives the same page.
  while (remaining.length > 0 && balanced.length < needed) {
    let candidateIndex = pick(false);
    if (candidateIndex === -1) candidateIndex = pick(true);
    if (candidateIndex === -1) candidateIndex = 0;

    const [selected] = remaining.splice(candidateIndex, 1);
    balanced.push(selected);
    const cId = selected.creator._id.toString();
    creatorCounts.set(cId, (creatorCounts.get(cId) || 0) + 1);
  }

  return balanced;
}

/**
 * Get social creative feed across creators with fair ranking and exposure balancing
 */
/**
 * Creators with posts, shaped for the feed: only what a card shows. Comments arrive as a count and the
 * last three, so a post with many comments or views costs the same to load as any other.
 */
function loadFeedCreators(query) {
  const arr = (field) => ({ $ifNull: [field, []] });
  return User.aggregate([
    { $match: query },
    { $project: {
      firstName: 1, lastName: 1, name: 1, email: 1, username: 1, seoSlug: 1, avatar: 1, bio: 1,
      categories: '$category', isVerified: 1, verificationSubscription: 1, rating: 1, priceRange: 1,
      startingPrice: 1, location: 1,
      services: { $map: { input: arr('$services'), as: 's', in: {
        _id: '$$s._id', title: '$$s.title', description: '$$s.description', images: '$$s.images',
        directLink: '$$s.directLink', packages: '$$s.packages', createdAt: '$$s.createdAt', quoteOf: '$$s.quoteOf',
        likes: arr('$$s.likes'),
        commentsCount: { $size: arr('$$s.comments') },
        recentComments: { $slice: [arr('$$s.comments'), -3] },
        impressionsCount: { $cond: [
          { $gt: [{ $ifNull: ['$$s.impressionsCount', 0] }, 0] },
          '$$s.impressionsCount',
          { $size: arr('$$s.impressions') }
        ] }
      } } }
    } }
  ]).exec(); // a real promise: run once, however many requests wait on it
}

const FEED_CACHE_MS = 15000;
const feedCache = new Map();
async function cachedFeedCreators(query) {
  const key = JSON.stringify(query, (k, v) => (v instanceof RegExp ? String(v) : v));
  const hit = feedCache.get(key);
  if (hit && Date.now() - hit.at < FEED_CACHE_MS) return hit.data;
  // Everyone who asks while the feed is being loaded waits for that one load (no pile-up of queries).
  if (feedCache.size > 50) feedCache.clear();
  const data = loadFeedCreators(query);
  feedCache.set(key, { at: Date.now(), data });
  data.catch(() => { if (feedCache.get(key)?.data === data) feedCache.delete(key); });
  return data;
}
/** Called after a post, like or comment changes so this server shows it at once. */
const clearFeedCache = () => feedCache.clear();
exports.clearFeedCache = clearFeedCache;

/** One creator's posts, shaped as feed posts. */
function flattenCreatorPosts(creator, viewer) {
  if (!Array.isArray(creator.services)) return [];
  const creatorName =
    `${creator.firstName || ''} ${creator.lastName || ''}`.trim() ||
    creator.name ||
    creator.username ||
    'Creator';
  const creatorUsername = creator.username || creator.seoSlug || '';
  const isVerified = isUserVerified(creator);
  const isFounderUser = isFounder(creator);
  return creator.services.map(service => {
    const likes = Array.isArray(service.likes) ? service.likes : [];
    const isLiked = viewer ? likes.some(id => id.toString() === viewer._id.toString()) : false;
    return {
      _id: service._id,
      serviceId: service._id,
      title: service.title,
      description: service.description,
      images: Array.isArray(service.images) ? service.images : [],
      directLink: service.directLink,
      packages: service.packages || [],
      createdAt: service.createdAt || new Date(),
      quoteOf: service.quoteOf || undefined,
      likesCount: likes.length,
      isLiked,
      commentsCount: service.commentsCount || 0,
      impressionsCount: service.impressionsCount || 0,
      recentComments: service.recentComments || [],
      creator: {
        _id: creator._id,
        name: creatorName,
        firstName: creator.firstName,
        lastName: creator.lastName,
        username: creatorUsername,
        avatar: creator.avatar || '',
        bio: creator.bio || '',
        categories: creator.categories || [],
        isVerified,
        isFounder: isFounderUser,
        rating: creator.rating || { average: 5.0, count: 0 },
        priceRange: creator.priceRange,
        startingPrice: creator.startingPrice,
        location: creator.location
      }
    };
  });
}

/** Feed posts by id (any creator). */
async function loadPostsByIds(ids, viewer) {
  const want = [...new Set(ids.map(String))].filter((id) => /^[0-9a-fA-F]{24}$/.test(id));
  if (!want.length) return new Map();
  const creators = await loadFeedCreators({ 'services._id': { $in: want.map((id) => new mongoose.Types.ObjectId(id)) } });
  const set = new Set(want);
  const map = new Map();
  for (const c of creators) {
    for (const p of flattenCreatorPosts(c, viewer)) {
      if (set.has(String(p.serviceId))) map.set(String(p.serviceId), p);
    }
  }
  return map;
}

/** Keeps the first item for each post (lists are already in display order). */
function onePerPost(list) {
  const seen = new Set();
  return list.filter((p) => {
    const id = String(p.serviceId || p._id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

const REPOST_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Feed items for reposts: the original post, marked with who reposted it. */
async function repostItems({ req, userBlockedIds, byUser, known }) {
  const filter = byUser ? { user: byUser } : { createdAt: { $gte: new Date(Date.now() - REPOST_WINDOW_MS) } };
  const reposts = await Repost.find(filter).sort({ createdAt: -1 }).limit(byUser ? 100 : 300).lean();
  if (!reposts.length) return [];
  const knownMap = new Map(known.map((p) => [String(p.serviceId), p]));
  const missing = reposts.map((r) => String(r.post)).filter((id) => !knownMap.has(id));
  if (missing.length && byUser) {
    for (const [id, p] of await loadPostsByIds(missing, req.user)) knownMap.set(id, p);
  }
  const people = await User.find({ _id: { $in: [...new Set(reposts.map((r) => String(r.user)))] } })
    .select('firstName lastName name username').lean();
  const nameOf = new Map(people.map((u) => [String(u._id), u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username || 'Someone']));
  const items = [];
  for (const r of reposts) {
    const original = knownMap.get(String(r.post));
    if (!original || !nameOf.has(String(r.user))) continue;
    if (userBlockedIds.has(String(r.user)) || userBlockedIds.has(String(original.creator._id))) continue;
    items.push({
      ...original,
      _id: `repost-${r._id}`,
      rankAt: r.createdAt,
      repostedBy: { _id: r.user, name: nameOf.get(String(r.user)) }
    });
  }
  return items;
}

/** Adds repost counts, the viewer's repost state and the quoted post to a page of feed posts. */
async function enrichPosts(posts, req) {
  if (!posts.length) return posts;
  const ids = [...new Set(posts.map((p) => String(p.serviceId || p._id)))].map((id) => new mongoose.Types.ObjectId(id));
  const quoteIds = posts.map((p) => p.quoteOf).filter(Boolean).map(String);
  const [reposts, quotes, mine, quoted] = await Promise.all([
    Repost.aggregate([{ $match: { post: { $in: ids } } }, { $group: { _id: '$post', n: { $sum: 1 } } }]),
    User.aggregate([
      { $match: { 'services.quoteOf': { $in: ids } } },
      { $unwind: '$services' },
      { $match: { 'services.quoteOf': { $in: ids } } },
      { $group: { _id: '$services.quoteOf', n: { $sum: 1 } } }
    ]),
    req.user ? Repost.find({ user: req.user._id, post: { $in: ids } }).distinct('post') : [],
    loadPostsByIds(quoteIds, req.user)
  ]);
  const count = new Map();
  for (const r of [...reposts, ...quotes]) count.set(String(r._id), (count.get(String(r._id)) || 0) + r.n);
  const mineSet = new Set(mine.map(String));
  return posts.map((p) => {
    const id = String(p.serviceId || p._id);
    const out = { ...p, repostsCount: count.get(id) || 0, isReposted: mineSet.has(id) };
    if (p.quoteOf) {
      const q = quoted.get(String(p.quoteOf));
      // A quoted post that was deleted shows as unavailable.
      out.quoted = q ? { _id: q._id, serviceId: q.serviceId, description: q.description, title: q.title, images: q.images, createdAt: q.createdAt, creator: q.creator } : null;
    }
    return out;
  });
}

exports.getFeed = catchAsync(async (req, res, next) => {
  const { tab = 'for-you', category, page = 1, limit = 15, since, creatorId, serviceId } = req.query;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(50, parseInt(limit, 10) || 15));

  // Determine blocked creators to filter out
  const userBlockedIds = new Set();
  if (req.user && Array.isArray(req.user.blockedUsers)) {
    req.user.blockedUsers.forEach(id => userBlockedIds.add(id.toString()));
  }

  // Find creators with published services
  const query = {
    'services.0': { $exists: true }
  };

  // Ids are cast here because an aggregation, unlike find(), does not turn strings into ObjectIds.
  if (serviceId && /^[0-9a-fA-F]{24}$/.test(serviceId)) {
    query['services._id'] = new mongoose.Types.ObjectId(serviceId);
  } else if (creatorId) {
    if (/^[0-9a-fA-F]{24}$/.test(creatorId)) {
      query._id = new mongoose.Types.ObjectId(creatorId);
    } else {
      query.$or = [{ seoSlug: creatorId }, { username: creatorId }];
    }
  }

  if (category && category !== 'All') {
    const safe = String(category).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.category = { $in: [new RegExp(`^${safe}$`, 'i')] };
  }

  // The main feed (not one creator or one post) is the same for everyone for a few seconds.
  const cacheable = !serviceId && !creatorId;
  const creators = cacheable ? await cachedFeedCreators(query) : await loadFeedCreators(query);

  // Flatten services into feed posts with creator identity
  let allCandidatePosts = [];
  creators.forEach(creator => {
    // Exclude if creator is blocked by the viewer
    if (userBlockedIds.has(creator._id.toString())) return;
    allCandidatePosts.push(...flattenCreatorPosts(creator, req.user));
  });

  // Ask for new posts since a timestamp (Refresh / New Post detection): originals only.
  if (since && !creatorId) {
    const sinceDate = new Date(since);
    const newItems = allCandidatePosts
      .filter(p => new Date(p.createdAt) > sinceDate)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const newPosts = await enrichPosts(newItems.slice(0, 10), req);
    return successResponse(res, 200, 'New posts count retrieved', {
      newPostsCount: newItems.length,
      newPosts
    });
  }

  // Reposts show in the feed (and on the reposter's profile) as the original post, marked "reposted".
  if (!serviceId) {
    const profileUserId = creatorId ? (creators[0]?._id || null) : null;
    if (!creatorId || profileUserId) {
      allCandidatePosts.push(...await repostItems({
        req,
        userBlockedIds,
        byUser: profileUserId,
        known: allCandidatePosts
      }));
    }
  }

  // If creatorId was requested, return only that creator's posts (and reposts) newest first
  if (creatorId) {
    allCandidatePosts.sort((a, b) => new Date(b.rankAt || b.createdAt).getTime() - new Date(a.rankAt || a.createdAt).getTime());
    allCandidatePosts = onePerPost(allCandidatePosts);
    const total = allCandidatePosts.length;
    const paginated = await enrichPosts(allCandidatePosts.slice((pageNum - 1) * limitNum, pageNum * limitNum), req);
    return successResponse(res, 200, 'Creator posts retrieved', {
      posts: paginated,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1
      }
    });
  }

  // Score candidate posts using the Fair Ranking Algorithm
  allCandidatePosts.forEach(post => {
    post._fairScore = calculatePostScore({
      post,
      tab,
      userBlockedIds,
      targetCategory: category
    });
  });

  // Sort by score descending
  allCandidatePosts.sort((a, b) => b._fairScore - a._fairScore);

  // Each post shows once: the best-ranked of the original and its reposts.
  allCandidatePosts = onePerPost(allCandidatePosts);

  // Apply creator-exposure balancing (diversity, anti-clustering, and exploration guarantee)
  const startIndex = (pageNum - 1) * limitNum;
  const balancedPosts = balanceCreatorExposure(allCandidatePosts, limitNum, startIndex + limitNum);

  const total = allCandidatePosts.length;
  const paginatedPosts = await enrichPosts(balancedPosts.slice(startIndex, startIndex + limitNum), req);

  // Clean internal score from response
  paginatedPosts.forEach(p => delete p._fairScore);

  successResponse(res, 200, 'Feed retrieved successfully', {
    posts: paginatedPosts,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum) || 1
    }
  });
});

/**
 * Record a view of a post.
 * A view counts once per person (signed in: their account; signed out: their device), never for the
 * post's own creator or for bots, and one network can add at most a few signed-out devices per post.
 * The unique (post, viewer) index makes the count safe when the same person sends several requests at once.
 */
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|curl|wget|python-requests|axios\//i;
const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;
const SIGNED_OUT_PER_NETWORK = 3;
const viewHash = (value) => crypto
  .createHmac('sha256', process.env.VIEW_HASH_SECRET || process.env.JWT_SECRET || 'myartelab-views')
  .update(String(value))
  .digest('hex')
  .slice(0, 32);

exports.recordImpression = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(serviceId)) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const creator = await User.findOne({ 'services._id': serviceId }).select('_id services._id services.impressions services.impressionsCount');
  const service = creator && creator.services.id(serviceId);
  if (!service) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const respond = (counted) => successResponse(res, 200, counted ? 'View recorded' : 'View already counted', {
    serviceId,
    counted,
    impressionsCount: (service.impressionsCount || 0) + (counted ? 1 : 0)
  });

  const userAgent = req.get('user-agent') || '';
  if (!userAgent || BOT_UA.test(userAgent)) return respond(false);

  let viewerKey;
  let ipHash = null;
  if (req.user) {
    const userId = req.user._id.toString();
    // The creator looking at their own post is not a view.
    if (userId === creator._id.toString()) return respond(false);
    // Already counted by the old per-post viewer list.
    if ((service.impressions || []).some(id => id.toString() === userId)) return respond(false);
    viewerKey = `u:${userId}`;
  } else {
    const deviceId = req.body && typeof req.body.viewerId === 'string' ? req.body.viewerId : '';
    if (!DEVICE_ID.test(deviceId)) return respond(false);
    viewerKey = `d:${viewHash(deviceId)}`;
    ipHash = viewHash(`ip:${req.ip}`);
    const fromNetwork = await PostView.countDocuments({ post: service._id, ipHash });
    if (fromNetwork >= SIGNED_OUT_PER_NETWORK) return respond(false);
  }

  let counted = false;
  try {
    const result = await PostView.updateOne(
      { post: service._id, viewerKey },
      { $setOnInsert: { post: service._id, viewerKey, ipHash, createdAt: new Date() } },
      { upsert: true }
    );
    counted = result.upsertedCount === 1;
  } catch (err) {
    if (err && err.code === 11000) counted = false; // the same viewer, at the same moment
    else throw err;
  }

  if (counted) {
    await User.updateOne({ 'services._id': service._id }, { $inc: { 'services.$.impressionsCount': 1 } });
  }
  respond(counted);
});

/**
 * Toggle like on a service / post
 */
exports.toggleLike = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;
  const userId = req.user._id;

  const creator = await User.findOne({ 'services._id': serviceId });
  if (!creator) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const service = creator.services.id(serviceId);
  if (!service) {
    return next(new ErrorHandler('Post not found', 404));
  }

  if (!Array.isArray(service.likes)) {
    service.likes = [];
  }

  const likeIndex = service.likes.findIndex(id => id.toString() === userId.toString());
  let isLiked = false;

  if (likeIndex > -1) {
    service.likes.splice(likeIndex, 1);
    isLiked = false;
  } else {
    service.likes.push(userId);
    isLiked = true;

    // Send real-time notification to the post creator (skip self-likes)
    if (userId.toString() !== creator._id.toString()) {
      const existingLike = await Notification.findOne({
        recipient: creator._id,
        sender: userId,
        type: 'post_like',
        'metadata.serviceId': serviceId,
        read: false
      });

      if (!existingLike) {
        const senderName = req.user.name || `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || 'Someone';
        const postTitle = service.title ? `"${service.title.slice(0, 40)}"` : 'your post';
        Notification.createNotification({
          recipient: creator._id,
          sender: userId,
          type: 'post_like',
          title: 'New Like on your Post',
          message: `${senderName} liked ${postTitle}`,
          link: `/post/${serviceId}`,
          metadata: { serviceId }
        }).catch(err => console.error('Failed to create post_like notification:', err));
      }
    }
  }

  await creator.save({ validateBeforeSave: false });

  successResponse(res, 200, isLiked ? 'Post liked' : 'Post unliked', {
    serviceId,
    isLiked,
    likesCount: service.likes.length
  });
});

/**
 * Repost a post, or undo the repost (X style). One repost per person per post.
 */
exports.toggleRepost = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;
  if (!/^[0-9a-fA-F]{24}$/.test(serviceId)) return next(new ErrorHandler('Post not found', 404));
  const owner = await User.findOne({ 'services._id': serviceId }).select('_id').lean();
  if (!owner) return next(new ErrorHandler('Post not found', 404));
  const userId = req.user._id;

  let isReposted;
  const removed = await Repost.findOneAndDelete({ user: userId, post: serviceId });
  if (removed) {
    isReposted = false;
  } else {
    try {
      await Repost.create({ user: userId, post: serviceId, owner: owner._id });
    } catch (err) {
      if (err.code !== 11000) throw err; // two taps at once: already reposted
    }
    isReposted = true;
    if (String(owner._id) !== String(userId)) {
      const already = await Notification.exists({ recipient: owner._id, sender: userId, type: 'post_repost', 'metadata.serviceId': serviceId });
      if (!already) {
        const senderName = req.user.name || `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || 'Someone';
        Notification.createNotification({
          recipient: owner._id,
          sender: userId,
          type: 'post_repost',
          title: 'New repost',
          message: `${senderName} reposted your post`,
          link: `/post/${serviceId}`,
          metadata: { serviceId }
        }).catch(() => {});
      }
    }
  }

  const [post] = await enrichPosts([{ _id: serviceId, serviceId }], req);
  successResponse(res, 200, isReposted ? 'Reposted' : 'Repost removed', {
    serviceId,
    isReposted,
    repostsCount: post.repostsCount
  });
});

/**
 * Get comments for a service / post
 */
exports.getComments = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;
  const { sort = 'latest' } = req.query;

  const creator = await User.findOne({ 'services._id': serviceId }).lean();
  if (!creator) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const service = (creator.services || []).find(s => s._id.toString() === serviceId);
  if (!service) {
    return next(new ErrorHandler('Post not found', 404));
  }

  let rawComments = Array.isArray(service.comments) ? [...service.comments] : [];
  const currentUserId = req.user?._id ? req.user._id.toString() : null;

  // Authoritatively lookup commenter verification status
  const userIds = rawComments.map(c => c.user).filter(Boolean);
  const userMap = new Map();
  if (userIds.length > 0) {
    const authors = await User.find({ _id: { $in: userIds } })
      .select('_id name email role seoSlug avatar isVerified isFounder verificationSubscription')
      .lean();
    authors.forEach(u => userMap.set(u._id.toString(), u));
  }

  let comments = rawComments.map(c => {
    const likes = Array.isArray(c.likes) ? c.likes : [];
    const isLiked = currentUserId ? likes.some(id => id.toString() === currentUserId) : false;
    const author = c.user ? userMap.get(c.user.toString()) : null;
    const isCommenterVerified = author ? isUserVerified(author) : false;
    return {
      _id: c._id,
      user: c.user,
      userName: c.userName,
      userAvatar: c.userAvatar || author?.avatar || '',
      // Where the name and photo link: a creator's public profile (clients have none).
      userProfile: author && author.role === 'creator' ? `/creator/${author.seoSlug || author._id}` : null,
      isVerified: isCommenterVerified,
      text: c.text,
      parentId: c.parentId || null,
      likesCount: likes.length,
      isLiked,
      createdAt: c.createdAt
    };
  });

  // Replies sit under their comment, oldest first; a reply whose comment is gone shows as a comment.
  const topIds = new Set(comments.filter(c => !c.parentId).map(c => c._id.toString()));
  const repliesByParent = new Map();
  for (const c of comments) {
    const pid = c.parentId ? c.parentId.toString() : null;
    if (pid && topIds.has(pid)) {
      if (!repliesByParent.has(pid)) repliesByParent.set(pid, []);
      repliesByParent.get(pid).push(c);
    }
  }
  const total = comments.length;
  comments = comments
    .filter(c => !c.parentId || !topIds.has(c.parentId.toString()))
    .map(c => ({
      ...c,
      replies: (repliesByParent.get(c._id.toString()) || []).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    }));

  if (sort === 'popular') {
    // Popular: sort by likes count and text length
    comments.sort((a, b) => (b.likesCount || 0) - (a.likesCount || 0) || b.text.length - a.text.length);
  } else {
    // Latest first
    comments.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  successResponse(res, 200, 'Comments retrieved successfully', {
    serviceId,
    comments,
    commentsCount: total
  });
});

/**
 * Add a comment to a service / post
 */
exports.addComment = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;
  const { text, parentId } = req.body;

  if (!text || !text.trim()) {
    return next(new ErrorHandler('Comment text is required', 400));
  }

  const creator = await User.findOne({ 'services._id': serviceId });
  if (!creator) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const service = creator.services.id(serviceId);
  if (!service) {
    return next(new ErrorHandler('Post not found', 404));
  }

  if (!Array.isArray(service.comments)) {
    service.comments = [];
  }

  // A reply: attach it under the top-level comment (a reply to a reply goes under the same comment).
  let parent = null;
  if (parentId) {
    parent = mongoose.Types.ObjectId.isValid(parentId) ? service.comments.id(parentId) : null;
    if (!parent) {
      return next(new ErrorHandler('The comment you are replying to was removed', 404));
    }
    if (parent.parentId) {
      parent = service.comments.id(parent.parentId) || parent;
    }
  }

  const newComment = {
    user: req.user._id,
    userName: req.user.name || req.user.username || 'User',
    userAvatar: req.user.avatar || '',
    text: text.trim().slice(0, 1000),
    parentId: parent ? parent._id : null,
    createdAt: new Date()
  };

  service.comments.push(newComment);
  await creator.save({ validateBeforeSave: false });

  const createdComment = service.comments[service.comments.length - 1];

  // Parse @mentions from comment text
  const senderName = req.user.name || `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || 'Someone';
  const preview = text.trim().slice(0, 60) + (text.trim().length > 60 ? '...' : '');
  const mentionMatches = text.match(/@([\w.-]+)/g);
  const uniqueHandles = [...new Set(mentionMatches ? mentionMatches.map(m => m.slice(1).toLowerCase()) : [])];

  let mentionedUsers = [];
  if (uniqueHandles.length > 0) {
    mentionedUsers = await User.find({
      $or: [
        { seoSlug: { $in: uniqueHandles } },
        { email: { $in: uniqueHandles.map(h => new RegExp('^' + h + '@', 'i')) } },
        { firstName: { $in: uniqueHandles.map(h => new RegExp('^' + h + '$', 'i')) } }
      ]
    }).select('_id name firstName lastName email seoSlug').lean();
  }

  // Deduplicate mentioned users by _id and filter out self-mentions
  const mentionedUserMap = new Map();
  for (const u of mentionedUsers) {
    if (u._id.toString() !== req.user._id.toString()) {
      mentionedUserMap.set(u._id.toString(), u);
    }
  }

  // Check if post creator was mentioned (to avoid double notifying the author)
  const creatorIdStr = creator._id.toString();
  const creatorWasMentioned = mentionedUserMap.has(creatorIdStr);
  if (creatorWasMentioned) {
    mentionedUserMap.delete(creatorIdStr);
  }

  // Notify post creator (skip if author commented on their own post)
  if (req.user._id.toString() !== creatorIdStr) {
    Notification.createNotification({
      recipient: creator._id,
      sender: req.user._id,
      type: creatorWasMentioned ? 'post_mention' : 'post_comment',
      title: creatorWasMentioned ? 'Mention on your Post' : 'New Comment on your Post',
      message: creatorWasMentioned ? `${senderName} mentioned you: "${preview}"` : `${senderName} commented: "${preview}"`,
      link: `/post/${serviceId}?comment=${createdComment._id}`,
      metadata: { serviceId, commentId: createdComment._id }
    }).catch(err => console.error('Failed to create post comment/mention notification:', err));
  }

  // Notify the person being replied to (once: not if they are the post creator or already mentioned)
  const repliedTo = parent ? service.comments.id(parentId) : null;
  const repliedToId = repliedTo && repliedTo.user ? repliedTo.user.toString() : null;
  if (repliedToId && repliedToId !== req.user._id.toString() && repliedToId !== creatorIdStr && !mentionedUserMap.has(repliedToId)) {
    Notification.createNotification({
      recipient: repliedTo.user,
      sender: req.user._id,
      type: 'post_reply',
      title: 'New reply',
      message: `${senderName} replied: "${preview}"`,
      link: `/post/${serviceId}?comment=${createdComment._id}`,
      metadata: { serviceId, commentId: createdComment._id, parentId: parent._id }
    }).catch(err => console.error('Failed to create post_reply notification:', err));
  }

  // Notify all other mentioned users individually
  for (const mentionedUser of mentionedUserMap.values()) {
    Notification.createNotification({
      recipient: mentionedUser._id,
      sender: req.user._id,
      type: 'post_mention',
      title: 'You were mentioned in a comment',
      message: `${senderName} mentioned you in a comment: "${preview}"`,
      link: `/post/${serviceId}?comment=${createdComment._id}`,
      metadata: { serviceId, commentId: createdComment._id, mentionedHandle: mentionedUser.seoSlug || mentionedUser.firstName }
    }).catch(err => console.error('Failed to create post_mention notification:', err));
  }

  const commentResponse = createdComment.toObject ? createdComment.toObject() : { ...createdComment };
  commentResponse.isVerified = isUserVerified(req.user);

  successResponse(res, 201, 'Comment added successfully', {
    comment: commentResponse,
    commentsCount: service.comments.length
  });
});

/**
 * Toggle like on a comment
 */
exports.toggleCommentLike = catchAsync(async (req, res, next) => {
  const { serviceId, commentId } = req.params;
  const userId = req.user._id;

  const creator = await User.findOne({ 'services._id': serviceId });
  if (!creator) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const service = creator.services.id(serviceId);
  if (!service) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const comment = (service.comments || []).id(commentId);
  if (!comment) {
    return next(new ErrorHandler('Comment not found', 404));
  }

  if (!Array.isArray(comment.likes)) {
    comment.likes = [];
  }

  const likeIndex = comment.likes.findIndex(id => id.toString() === userId.toString());
  const isLiked = likeIndex === -1;

  if (likeIndex > -1) {
    comment.likes.splice(likeIndex, 1);
  } else {
    comment.likes.push(userId);
    // Send notification to comment author (skip if self-like)
    if (comment.user && comment.user.toString() !== userId.toString()) {
      const senderName = req.user.name || `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || 'Someone';
      const preview = (comment.text || '').slice(0, 40) + ((comment.text || '').length > 40 ? '...' : '');
      Notification.createNotification({
        recipient: comment.user,
        sender: userId,
        type: 'comment_like',
        title: 'New Like on Your Comment',
        message: `${senderName} liked your comment: "${preview}"`,
        link: `/post/${serviceId}`,
        metadata: {
          serviceId,
          commentId: comment._id
        }
      }).catch(err => console.error('Failed to create comment_like notification:', err));
    }
  }

  comment.likesCount = comment.likes.length;
  await creator.save({ validateBeforeSave: false });

  successResponse(res, 200, isLiked ? 'Comment liked' : 'Comment unliked', {
    isLiked,
    likesCount: comment.likes.length,
    commentId: comment._id
  });
});

/**
 * Get a single service / post by ID with author details
 */
exports.getServiceById = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;

  const creator = await User.findOne({ 'services._id': serviceId })
    .select('firstName lastName name username seoSlug email avatar isVerified isFounder verificationSubscription category rating location bio services')
    .lean();

  if (!creator) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const service = (creator.services || []).find(s => s._id.toString() === serviceId);
  if (!service) {
    return next(new ErrorHandler('Post not found', 404));
  }

  const likes = Array.isArray(service.likes) ? service.likes : [];
  const isLiked = req.user ? likes.some(id => id.toString() === req.user._id.toString()) : false;
  const comments = Array.isArray(service.comments) ? service.comments : [];

  const formattedPost = {
    _id: service._id,
    title: service.title,
    description: service.description,
    category: service.category,
    images: service.images || [],
    packages: service.packages || [],
    likes: likes,
    likesCount: likes.length,
    commentsCount: comments.length,
    impressionsCount: service.impressionsCount || 0,
    isLiked,
    createdAt: service.createdAt,
    quoteOf: service.quoteOf || undefined,
    creator: {
      _id: creator._id,
      name: creator.name || `${creator.firstName || ''} ${creator.lastName || ''}`.trim() || 'Creator',
      username: creator.username || creator.seoSlug || '',
      avatar: creator.avatar,
      isVerified: isUserVerified(creator),
      isFounder: isFounder(creator),
      category: creator.category,
      rating: creator.rating?.average || 0,
      location: creator.location,
      bio: creator.bio
    }
  };

  const [post] = await enrichPosts([formattedPost], req);
  successResponse(res, 200, 'Post retrieved successfully', { post });
});

/**
 * Get all services for the authenticated user
 */
exports.getMyServices = catchAsync(async (req, res, next) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    return next(new ErrorHandler('User not found', 404));
  }

  successResponse(res, 200, 'Services retrieved successfully', {
    services: user.services || []
  });
});

/**
 * Add a new service / social post
 */
exports.addService = catchAsync(async (req, res, next) => {
  const { title, description, directLink, images, quoteOf } = req.body;

  // A quote: the post being quoted must exist.
  let quoted = null;
  if (quoteOf !== undefined && quoteOf !== null && quoteOf !== '') {
    if (!/^[0-9a-fA-F]{24}$/.test(String(quoteOf))) return next(new ErrorHandler('Post not found', 404));
    quoted = await User.findOne({ 'services._id': quoteOf }).select('_id services._id services.title').lean();
    if (!quoted) return next(new ErrorHandler('Post not found', 404));
  }

  const user = await User.findById(req.user._id);
  if (!user) {
    return next(new ErrorHandler('User not found', 404));
  }

  // Allow any authenticated creative member to publish artwork / social post
  if (user.role !== 'creator') {
    user.role = 'creator';
    // A creator needs at least one valid category; "other" until they pick theirs.
    if (!user.category || user.category.length === 0) {
      user.category = ['other'];
    }
  }

  // Ensure user has a valid seoSlug
  if (!user.seoSlug && typeof user.generateSlug === 'function') {
    await user.generateSlug();
  }

  if (!description || !description.trim()) {
    return next(new ErrorHandler('Description or caption is required', 400));
  }

  const trimmedDesc = description.trim();
  const effectiveTitle = (title && title.trim())
    ? title.trim().slice(0, 100)
    : (trimmedDesc.slice(0, 60) + (trimmedDesc.length > 60 ? '...' : ''));

  // Photos and videos, in the order the creator chose. Only files uploaded to MyArteLab are accepted.
  const imageList = Array.isArray(images)
    ? images.filter(isOwnUpload).slice(0, MAX_POST_MEDIA)
    : [];

  // Normalize direct link: ensure valid http(s) URL if provided
  let normalizedLink = undefined;
  if (directLink && typeof directLink === 'string' && directLink.trim()) {
    let clean = directLink.trim();
    if (!/^https?:\/\//i.test(clean)) {
      clean = `https://${clean}`;
    }
    normalizedLink = clean;
  }

  if (!Array.isArray(user.services)) {
    user.services = [];
  }

  const newService = {
    title: effectiveTitle,
    description: trimmedDesc,
    images: imageList,
    directLink: normalizedLink,
    likes: [],
    comments: [],
    impressions: [],
    impressionsCount: 0,
    createdAt: new Date(),
    ...(quoted ? { quoteOf: new mongoose.Types.ObjectId(String(quoteOf)) } : {})
  };

  user.services.push(newService);
  await user.save({ validateBeforeSave: false });

  const created = user.services[user.services.length - 1];

  if (quoted && String(quoted._id) !== String(user._id)) {
    const senderName = user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Someone';
    Notification.createNotification({
      recipient: quoted._id,
      sender: user._id,
      type: 'post_quote',
      title: 'New quote',
      message: `${senderName} quoted your post`,
      link: `/post/${created._id}`,
      metadata: { serviceId: String(quoteOf), quoteId: String(created._id) }
    }).catch(() => {});
  }

  successResponse(res, 201, 'Service published successfully', {
    service: created,
    services: user.services
  });
});

/**
 * Update an existing service
 */
exports.updateService = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;
  const { title, description, directLink } = req.body;

  const user = await User.findById(req.user._id);

  if (user.role !== 'creator') {
    return next(new ErrorHandler('Only creators can update services', 403));
  }

  const service = user.services.id(serviceId);
  if (!service) {
    return next(new ErrorHandler('Service not found', 404));
  }

  if (title) service.title = title.trim();
  if (description) service.description = description.trim();
  if (directLink !== undefined) {
    service.directLink = directLink ? directLink.trim() : undefined;
  }

  await user.save({ validateBeforeSave: false });

  successResponse(res, 200, 'Service updated successfully', {
    service,
    services: user.services
  });
});

/**
 * Delete a service / creative post
 */
exports.deleteService = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;

  if (!req.user || !req.user._id) {
    return next(new ErrorHandler('Authentication required', 401));
  }

  const user = await User.findById(req.user._id);
  if (!user) {
    return next(new ErrorHandler('User not found', 404));
  }

  const service = user.services.id(serviceId);
  if (!service) {
    return next(new ErrorHandler('Post not found or you are not authorized to delete it', 404));
  }

  user.services.pull(serviceId);
  await user.save({ validateBeforeSave: false });
  await Repost.deleteMany({ post: serviceId });

  successResponse(res, 200, 'Post deleted successfully', {
    serviceId,
    services: user.services
  });
});

/**
 * Upload service image
 */
exports.uploadServiceImage = catchAsync(async (req, res, next) => {
  const { serviceId } = req.params;

  if (!req.file) {
    return next(new ErrorHandler('Please upload an image', 400));
  }

  const user = await User.findById(req.user._id);

  if (user.role !== 'creator') {
    return next(new ErrorHandler('Only creators can upload service images', 403));
  }

  const service = user.services.id(serviceId);
  if (!service) {
    return next(new ErrorHandler('Service not found', 404));
  }

  if (service.images.length >= MAX_POST_MEDIA) {
    return next(new ErrorHandler('Up to 10 photos and videos allowed per service', 400));
  }

  const result = await uploadServiceImage(req.file.buffer);

  service.images.push(result.secure_url);
  await user.save({ validateBeforeSave: false });

  successResponse(res, 200, 'Service image uploaded successfully', {
    service,
    imageUrl: result.secure_url
  });
});

/**
 * Delete service image
 */
exports.deleteServiceImage = catchAsync(async (req, res, next) => {
  const { serviceId, imageIndex } = req.params;

  const user = await User.findById(req.user._id);

  if (user.role !== 'creator') {
    return next(new ErrorHandler('Only creators can delete service images', 403));
  }

  const service = user.services.id(serviceId);
  if (!service) {
    return next(new ErrorHandler('Service not found', 404));
  }

  const index = parseInt(imageIndex, 10);
  if (isNaN(index) || index < 0 || index >= service.images.length) {
    return next(new ErrorHandler('Invalid image index', 400));
  }

  service.images.splice(index, 1);
  await user.save({ validateBeforeSave: false });

  successResponse(res, 200, 'Service image deleted successfully', {
    service
  });
});
