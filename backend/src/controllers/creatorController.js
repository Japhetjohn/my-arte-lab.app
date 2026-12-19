const User = require('../models/User');
const Review = require('../models/Review');
const { successResponse, paginatedResponse } = require('../utils/apiResponse');
const { ErrorHandler, catchAsync } = require('../utils/errorHandler');
const { escapeRegex } = require('../utils/sanitize');
const recommendationEngine = require('../services/recommendationEngine');
const { isUserVerified, isFounder } = require('../utils/verificationHelper');
const { toPublicCreator } = require('../utils/publicCreator');

// Simple stemmer: removes common suffixes to match word roots
// e.g., "photographer" -> "photograph", "designers" -> "design"
function stemWord(word) {
  const w = word.toLowerCase();
  const suffixes = [
    'ing', 'ers', 'er', 'ors', 'or', 'ies', 'ied', 'ied', 'ies',
    's', 'ed', 'ly', 'ment', 'tion', 'sion', 'ness', 'ful', 'less',
    'est', 'ist', 'ism', 'ize', 'ise', 'ify', 'en', 'able', 'ible'
  ];
  for (const suffix of suffixes) {
    if (w.length > suffix.length + 2 && w.endsWith(suffix)) {
      return w.slice(0, -suffix.length);
    }
  }
  return w;
}

// Build a regex that matches the word OR its stem
// e.g., "photographer" matches /photographer|photograph/i
function buildFuzzyRegex(word) {
  const stem = stemWord(word);
  if (stem !== word.toLowerCase() && stem.length > 2) {
    // Match the full word OR the stem as a prefix of other words
    // photographer|photograph -> matches "photographer", "photography", "photographs"
    return new RegExp(`(?:${escapeRegex(word)}|${escapeRegex(stem)})`, 'i');
  }
  return new RegExp(escapeRegex(word), 'i');
}

// Fields for the creators list. Posts come as ids only (enough to count them and score the profile).
const CREATOR_LIST_FIELDS = 'firstName lastName name username seoSlug email avatar coverImage bio category skills location rating reviewCount completedBookings startingPrice priceRange portfolio services._id availability responseTime isVerified isEmailVerified isPhoneVerified verificationSubscription badges role isActive createdAt lastActive';

// The directory changes slowly: each search is kept for a few seconds so busy moments cost one query.
const LIST_CACHE_MS = 15000;
const listCache = new Map();
async function cachedCreatorList(query) {
  const key = JSON.stringify(query, (k, v) => (v instanceof RegExp ? String(v) : v));
  const hit = listCache.get(key);
  if (hit && Date.now() - hit.at < LIST_CACHE_MS) return hit.data;
  // Everyone who asks while the list is being loaded waits for that one load.
  if (listCache.size > 200) listCache.clear();
  const data = User.find(query).select(CREATOR_LIST_FIELDS).lean().then((rows) => {
    rows.forEach((c) => { c.postsCount = Array.isArray(c.services) ? c.services.length : 0; });
    return rows;
  });
  listCache.set(key, { at: Date.now(), data });
  data.catch(() => { if (listCache.get(key)?.data === data) listCache.delete(key); });
  return data;
}

exports.getAllCreators = catchAsync(async (req, res, next) => {
  const {
    category,
    search,
    q,
    minRating,
    location,
    sortBy = 'trending',
    page = 1,
    limit = 12
  } = req.query;
  
  const actualLimit = parseInt(limit) === 1000 ? 1000 : parseInt(limit) || 12;
  const query = { role: 'creator', isActive: true };

  // Exclude current authenticated user so a creator never sees themselves in hiring lists
  if (req.user && req.user._id) {
    query._id = { $ne: req.user._id };
  }

  if (category && category !== 'all') {
    query.category = { $in: [category] };
  }

  // Unified search: fuzzy matching with stemming
  const searchTerm = q || search;
  
  if (searchTerm) {
    const term = searchTerm.trim().toLowerCase();
    
    // Stop words to ignore
    const stopWords = new Set(['in', 'at', 'near', 'around', 'the', 'a', 'an', 'and', 'or', 'of', 'for', 'to', 'from', 'with', 'by']);
    
    // Split into meaningful keywords
    const keywords = term.split(/\s+/)
      .filter(k => k.length > 1 && !stopWords.has(k));
    
    // Build AND conditions: EACH keyword must match at least one field
    // "photographers in lagos" -> photographer AND lagos must both match
    const keywordConditions = keywords.map(keyword => {
      const fuzzyRegex = buildFuzzyRegex(keyword);
      return {
        $or: [
          { firstName: { $regex: fuzzyRegex } },
          { lastName: { $regex: fuzzyRegex } },
          { bio: { $regex: fuzzyRegex } },
          { skills: { $in: [fuzzyRegex] } },
          { category: { $in: [fuzzyRegex] } },
          { 'location.localArea': { $regex: fuzzyRegex } },
          { 'location.state': { $regex: fuzzyRegex } },
          { 'location.country': { $regex: fuzzyRegex } }
        ]
      };
    });
    
    if (keywordConditions.length === 1) {
      query.$or = keywordConditions[0].$or;
    } else if (keywordConditions.length > 1) {
      query.$and = keywordConditions;
    }
  }

  if (minRating) {
    const rating = parseFloat(minRating);
    if (!isNaN(rating) && rating >= 0 && rating <= 5) {
      query['rating.average'] = { $gte: rating };
    }
  }

  // Legacy location param support
  if (location && !searchTerm) {
    const escapedLocation = escapeRegex(location);
    query.$or = query.$or || [];
    query.$or.push(
      { 'location.localArea': { $regex: escapedLocation, $options: 'i' } },
      { 'location.state': { $regex: escapedLocation, $options: 'i' } },
      { 'location.country': { $regex: escapedLocation, $options: 'i' } }
    );
  }

  const skip = actualLimit === 1000 ? 0 : (parseInt(page) - 1) * actualLimit;

  // Fetch all matching creators first (for activity-based sorting)
  // Only what a creator card and the ranking need: posts are counted, not sent.
  let creators = (await cachedCreatorList(query)).map((c) => ({ ...c }));

  // Apply sorting based on sortBy parameter
  if (sortBy === 'trending') {
    // Use recommendation engine for activity-based sorting
    const sorted = await recommendationEngine.getCreatorsByActivity(creators, { limit: creators.length });
    creators = sorted.map(s => s.creator);
  } else {
    // Apply traditional sorting
    let sort = {};
    switch (sortBy) {
      case 'rating':
        sort = { 'rating.average': -1, 'rating.count': -1 };
        break;
      case 'newest':
        sort = { createdAt: -1 };
        break;
      case 'popular':
        sort = { completedBookings: -1 };
        break;
      case 'active':
        sort = { lastActive: -1 };
        break;
      default:
        sort = { 'rating.average': -1 };
    }
    
    // Sort creators array
    creators = creators.sort((a, b) => {
      if (sortBy === 'rating') {
        const aRating = a.rating?.average || 0;
        const bRating = b.rating?.average || 0;
        if (bRating !== aRating) return bRating - aRating;
        return (b.rating?.count || 0) - (a.rating?.count || 0);
      }
      if (sortBy === 'newest') {
        return new Date(b.createdAt) - new Date(a.createdAt);
      }
      if (sortBy === 'popular') {
        return (b.completedBookings || 0) - (a.completedBookings || 0);
      }
      if (sortBy === 'active') {
        return new Date(b.lastActive || 0) - new Date(a.lastActive || 0);
      }
      return 0;
    });
  }

  // Apply pagination (skip if fetching all)
  const total = creators.length;
  const paginatedCreators = actualLimit === 1000 
    ? creators 
    : creators.slice(skip, skip + actualLimit);

  // Add name virtual field and profile completeness score to each creator
  const creatorsWithMeta = paginatedCreators.map(creator => {
    const profileScore = recommendationEngine.calculateProfileCompleteness(creator);
    const activityScore = recommendationEngine.calculateActivityScore(creator.lastActive);
    
    const { services, ...rest } = creator;
    return toPublicCreator({
      ...rest,
      id: creator._id.toString(),
      name: `${creator.firstName || ''} ${creator.lastName || ''}`.trim(),
      isVerified: isUserVerified(creator),
      isFounder: isFounder(creator),
      postsCount: creator.postsCount,
      _profileScore: Math.round(profileScore * 100),
      _activityScore: Math.round(activityScore * 100)
    });
  });

  paginatedResponse(res, 200, 'Creators retrieved successfully', creatorsWithMeta, {
    page: actualLimit === 1000 ? 1 : parseInt(page),
    limit: actualLimit,
    total
  });
});

/**
 * Get personalized creator recommendations
 * Uses TensorFlow.js algorithm behind the scenes
 */
exports.getRecommendedCreators = catchAsync(async (req, res, next) => {
  const { limit = 20 } = req.query;
  const userId = req.user?._id;

  if (!userId) {
    // Return top rated if not logged in
    const creators = await User.find({ role: 'creator', isActive: true })
      .select('-password')
      .sort({ 'rating.average': -1 })
      .limit(parseInt(limit))
      .lean();

    return successResponse(res, 200, 'Creators retrieved', {
      creators: creators.map(c => toPublicCreator({
        ...c,
        id: c._id.toString(),
        name: `${c.firstName || ''} ${c.lastName || ''}`.trim(),
        isVerified: isUserVerified(c),
        isFounder: isFounder(c)
      }))
    });
  }

  // Get current user
  const user = await User.findById(userId).lean();
  if (!user) {
    return next(new ErrorHandler('User not found', 404));
  }

  // Fetch all active creators
  const allCreators = await User.find({
    role: 'creator',
    isActive: true,
    _id: { $ne: userId }
  })
    .select('-password')
    .lean();

  // Apply TensorFlow recommendation algorithm
  const recommendations = await recommendationEngine.getRecommendations(
    user,
    allCreators,
    { limit: parseInt(limit) }
  );

  // Format response
  const creators = recommendations.map(({ creator, totalScore, distance }) => toPublicCreator({
    ...creator,
    id: creator._id.toString(),
    name: `${creator.firstName || ''} ${creator.lastName || ''}`.trim(),
    isVerified: isUserVerified(creator),
    isFounder: isFounder(creator),
    // Include distance for info (but don't show in UI)
    _distance: distance ? Math.round(distance) : null,
    _matchScore: Math.round(totalScore * 100)
  }));

  successResponse(res, 200, 'Recommended creators retrieved', { creators });
});

/**
 * Get trending creators based on weekly activity
 * Prioritizes: Active creators > Complete profiles > High ratings
 */
exports.getTrendingCreators = catchAsync(async (req, res, next) => {
  const { limit = 10 } = req.query;

  const query = { role: 'creator', isActive: true };
  if (req.user && req.user._id) {
    query._id = { $ne: req.user._id };
  }

  // Fetch all active creators (excluding current user)
  const allCreators = await User.find(query)
    .select('-password')
    .lean();

  // Get trending with new algorithm
  const trending = await recommendationEngine.getTrendingCreators(
    allCreators,
    new Map(), // Activity data from tracking service (optional)
    { 
      limit: parseInt(limit),
      minProfileCompleteness: 0.25 // At least 25% profile complete
    }
  );

  const creators = trending.map(({ creator, trendScore, activityScore, profileScore }) => toPublicCreator({
    ...creator,
    id: creator._id.toString(),
    name: `${creator.firstName || ''} ${creator.lastName || ''}`.trim(),
    isVerified: isUserVerified(creator),
    isFounder: isFounder(creator),
    _trendScore: Math.round(trendScore),
    _activityScore: Math.round(activityScore * 100),
    _profileScore: Math.round(profileScore * 100)
  }));

  successResponse(res, 200, 'Trending creators retrieved', { 
    creators,
    total: creators.length,
    message: creators.length === 0 ? 
      'No trending creators found. Creators need to be active and have at least 25% profile completion.' : 
      undefined
  });
});

exports.getCreatorProfile = catchAsync(async (req, res, next) => {
  const creator = await User.findOne({
    _id: req.params.id,
    role: 'creator',
    isActive: true
  }).select('-password');

  if (!creator) {
    return next(new ErrorHandler('Creator not found', 404));
  }

  const reviews = await Review.find({
    creator: creator._id,
    isPublished: true
  })
    .populate('reviewer', 'name avatar')
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  successResponse(res, 200, 'Creator profile retrieved successfully', {
    creator: toPublicCreator(creator.getPublicProfile()),
    reviews
  });
});

exports.getCreatorProfileBySlug = catchAsync(async (req, res, next) => {
  const creator = await User.findOne({
    seoSlug: req.params.slug,
    role: 'creator',
    isActive: true
  }).select('-password');

  if (!creator) {
    return next(new ErrorHandler('Creator not found', 404));
  }

  const reviews = await Review.find({
    creator: creator._id,
    isPublished: true
  })
    .populate('reviewer', 'name avatar')
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  successResponse(res, 200, 'Creator profile retrieved successfully', {
    creator: toPublicCreator(creator.getPublicProfile()),
    reviews
  });
});

exports.getFeaturedCreators = catchAsync(async (req, res, next) => {
  const { limit = 6 } = req.query;

  const query = {
    role: 'creator',
    isActive: true,
    'rating.average': { $gte: 4.5 },
    completedBookings: { $gte: 5 }
  };
  if (req.user && req.user._id) {
    query._id = { $ne: req.user._id };
  }

  const creators = await User.find(query)
    .select('-password -twoFactorSecret -twoFactorBackupCodes -emailVerificationToken -passwordResetToken -loginAttempts -lockUntil')
    .sort({ 'rating.average': -1, completedBookings: -1 })
    .lean();

  // Authoritatively filter and map only actively verified featured creators
  const verifiedFeatured = creators
    .filter(c => isUserVerified(c))
    .slice(0, parseInt(limit))
    .map(creator => toPublicCreator({
      ...creator,
      id: creator._id.toString(),
      name: `${creator.firstName || ''} ${creator.lastName || ''}`.trim(),
      isVerified: true,
      isFounder: isFounder(creator)
    }));

  successResponse(res, 200, 'Featured creators retrieved successfully', { creators: verifiedFeatured });
});

exports.getCreatorStats = catchAsync(async (req, res, next) => {
  const stats = await User.aggregate([
    { $match: { role: 'creator', isActive: true } },
    {
      $group: {
        _id: null,
        totalCreators: { $sum: 1 },
        avgRating: { $avg: '$rating.average' },
        totalCompletedBookings: { $sum: '$completedBookings' }
      }
    }
  ]);

  const categoryStats = await User.aggregate([
    { $match: { role: 'creator', isActive: true } },
    { $unwind: '$category' },
    {
      $group: {
        _id: '$category',
        count: { $sum: 1 }
      }
    }
  ]);

  successResponse(res, 200, 'Creator statistics retrieved successfully', {
    overall: stats[0] || { totalCreators: 0, avgRating: 0, totalCompletedBookings: 0 },
    byCategory: categoryStats
  });
});

/**
 * Update creator availability status
 * POST /api/creators/availability
 */
exports.updateAvailability = catchAsync(async (req, res, next) => {
  const { availability } = req.body;
  const userId = req.user._id;

  // Validate availability value
  const validStatuses = ['available', 'busy', 'unavailable'];
  if (!validStatuses.includes(availability)) {
    return next(new ErrorHandler('Invalid availability status. Must be: available, busy, or unavailable', 400));
  }

  // Update user availability
  const user = await User.findByIdAndUpdate(
    userId,
    { availability },
    { new: true, runValidators: true }
  );

  if (!user) {
    return next(new ErrorHandler('User not found', 404));
  }

  successResponse(res, 200, 'Availability updated successfully', {
    availability: user.availability
  });
});

/**
 * Get creator availability status
 * GET /api/creators/:id/availability
 */
exports.getAvailability = catchAsync(async (req, res, next) => {
  const creatorId = req.params.id;

  const creator = await User.findById(creatorId)
    .select('availability firstName lastName')
    .lean();

  if (!creator) {
    return next(new ErrorHandler('Creator not found', 404));
  }

  successResponse(res, 200, 'Availability retrieved', {
    availability: creator.availability || 'available',
    lastUpdated: creator.updatedAt
  });
});
