/**
 * Analytics dashboard API. Mounted at /api/analystics. Read-only except for the support desk
 * (replies, notes, status, priority) and verified badges given from the dashboard.
 *
 * Sign-in uses MyArteLab accounts (same email and password as the app), and only the accounts listed in
 * DASHBOARD_ADMIN_EMAILS (comma-separated, server environment) can open it. Nothing here changes money or ledger data.
 */
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
let bcrypt;
try { bcrypt = require('bcrypt'); } catch { bcrypt = require('bcryptjs'); }

const User = require('../models/User');
const Booking = require('../models/Booking');
const Project = require('../models/Project');
const Transaction = require('../models/Transaction');
const Settlement = require('../models/Settlement');
const WithdrawalTransaction = require('../models/WithdrawalTransaction');
const FundingTransaction = require('../models/FundingTransaction');
const SolanaDeposit = require('../models/SolanaDeposit');
const SwitchWallet = require('../models/SwitchWallet');
const Message = require('../models/Message');
const Review = require('../models/Review');
const Application = require('../models/Application');
const PostView = require('../models/PostView');
const ErrorLog = require('../models/ErrorLog');
const SupportTicket = require('../models/SupportTicket');
const support = require('../services/supportService');
const BadgeGrant = require('../models/BadgeGrant');
const badges = require('../services/badgeGrantService');
const { isFounder: isFounderUser, getVerificationDetails } = require('../utils/verificationHelper');
const { catchAsync } = require('../utils/errorHandler');

const router = express.Router();
const AUDIENCE = 'myartelab-analytics';
const TOKEN_HOURS = 12;
const HELD_BOOKING_STATUSES = ['confirmed', 'in_progress', 'delivered', 'disputed'];
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round6 = (n) => Math.round((Number(n) || 0) * 1e6) / 1e6;
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const oid = (id) => (mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(String(id)) : null);
const fullName = (u) => (u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || 'Unknown' : 'Deleted user');

// ---------- Sign in ----------

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ success: false, error: 'Too many attempts. Try again in 15 minutes.' })
});

const adminEmails = () =>
  String(process.env.DASHBOARD_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

// A throwaway hash so an unknown email takes as long as a wrong password.
let dummyHash = null;
const dummyCompare = async (password) => {
  if (!dummyHash) dummyHash = await bcrypt.hash('not-a-real-password', 12);
  return bcrypt.compare(password, dummyHash);
};

router.post('/login', loginLimiter, catchAsync(async (req, res) => {
  const admins = adminEmails();
  if (!admins.length || !process.env.JWT_SECRET) {
    return res.status(503).json({ success: false, error: 'Dashboard sign-in is not set up on the server.' });
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const user = admins.includes(email) ? await User.findOne({ email }).select('+password') : null;
  if (!user) {
    await dummyCompare(password);
    console.warn(`[SECURITY] Failed analytics dashboard sign-in from IP: ${req.ip}`);
    return res.status(401).json({ success: false, error: 'Wrong email or password.' });
  }
  if (user.isLocked()) {
    return res.status(423).json({ success: false, error: 'Account is locked after too many attempts. Try again later.' });
  }
  if (!(await user.comparePassword(password))) {
    await user.incLoginAttempts();
    console.warn(`[SECURITY] Failed analytics dashboard sign-in for an admin account from IP: ${req.ip}`);
    return res.status(401).json({ success: false, error: 'Wrong email or password.' });
  }
  if (user.isActive === false) return res.status(403).json({ success: false, error: 'This account is disabled.' });
  if (user.loginAttempts > 0) await user.resetLoginAttempts();
  const token = jwt.sign({ sub: String(user._id), email: user.email }, process.env.JWT_SECRET, { audience: AUDIENCE, expiresIn: `${TOKEN_HOURS}h` });
  res.json({ success: true, data: { token, email: user.email, name: fullName(user), expiresIn: TOKEN_HOURS * 3600 } });
}));

// Every request re-checks the account: removing an email from DASHBOARD_ADMIN_EMAILS or disabling the account
// ends access straight away.
const requireOwner = catchAsync(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const deny = (error) => res.status(401).json({ success: false, error });
  if (!token) return deny('Sign in required.');
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { audience: AUDIENCE });
  } catch {
    return deny('Session expired. Sign in again.');
  }
  const user = oid(payload.sub) ? await User.findById(payload.sub).select('email isActive').lean() : null;
  const email = String(user?.email || '').toLowerCase();
  if (!user || user.isActive === false || !adminEmails().includes(email) || email !== String(payload.email || '').toLowerCase()) {
    return deny('Session expired. Sign in again.');
  }
  req.dashboardAdmin = { id: user._id, email };
  res.set('Cache-Control', 'no-store');
  next();
});

router.use(requireOwner);
router.get('/session', (req, res) => res.json({ success: true, data: { ok: true } }));

// ---------- Helpers ----------

const RANGES = { '7d': 7, '30d': 30, '90d': 90, '365d': 365 };
function rangeOf(q) {
  const key = RANGES[q] ? q : q === 'all' ? 'all' : '30d';
  const now = new Date();
  if (key === 'all') return { key, since: new Date(0), prevSince: new Date(0), now, days: null };
  const days = RANGES[key];
  const since = new Date(now.getTime() - days * 864e5);
  return { key, since, prevSince: new Date(since.getTime() - days * 864e5), now, days };
}

const sumOf = async (Model, match, field) => {
  const [r] = await Model.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: { $ifNull: [field, 0] } }, count: { $sum: 1 } } }]);
  return { total: round6(r?.total), count: r?.count || 0 };
};

const countBy = async (Model, field, match = {}) => {
  const rows = await Model.aggregate([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [r._id || 'unknown', r.n]));
};

/** Daily buckets (or monthly for a year / all time) for one dated value. */
async function series(Model, match, dateField, valueExpr, range) {
  const unit = range.key === '365d' || range.key === 'all' ? 'month' : 'day';
  const fmt = unit === 'month' ? '%Y-%m' : '%Y-%m-%d';
  const rows = await Model.aggregate([
    { $match: { ...match, [dateField]: { $gte: range.since } } },
    { $group: { _id: { $dateToString: { format: fmt, date: `$${dateField}` } }, v: { $sum: valueExpr } } },
    { $sort: { _id: 1 } }
  ]);
  return rows.map((r) => ({ t: r._id, v: round2(r.v) }));
}

/** Platform revenue rows (10% booking/project fees on release + verification fees), each with a date. */
const revenueSources = (since, until = new Date()) => ({
  bookings: sumOf(Booking, { paymentStatus: 'released', $or: [{ fundsReleasedAt: { $gte: since, $lt: until } }, { fundsReleasedAt: null, updatedAt: { $gte: since, $lt: until } }] }, '$platformFee'),
  projects: sumOf(Project, { paymentStatus: 'released', updatedAt: { $gte: since, $lt: until } }, '$platformFee'),
  verification: sumOf(Transaction, { type: 'verification', status: 'completed', createdAt: { $gte: since, $lt: until } }, '$amount')
});

async function revenueBetween(since, until) {
  const s = revenueSources(since, until);
  const [b, p, v] = await Promise.all([s.bookings, s.projects, s.verification]);
  return { total: round6(b.total + p.total + v.total), bookings: b.total, projects: p.total, verification: v.total };
}

// ---------- Overview ----------

router.get('/overview', catchAsync(async (req, res) => {
  const range = rangeOf(req.query.range);
  const { since, prevSince, now } = range;
  const inRange = { $gte: since };
  const prevRange = { $gte: prevSince, $lt: since };

  const [
    usersTotal, usersByRole, newUsers, newUsersPrev, activeUsers, verifiedCreators, emailVerified, founders,
    walletTotals, revenue, revenuePrev, gmv, gmvPrev, bookingsByStatus, bookingsNew, bookingsNewPrev, paymentsByStatus,
    projectsByStatus, deposits, withdrawals, refunds, networkFees, legacyNetworkFees,
    settlementsByStatus, platformFeesSent, withdrawalsByStatus, fundingByStatus,
    postsAgg, postsNew, views, messages, reviewsAgg, errors24h, needsReview, disputesOpen
  ] = await Promise.all([
    User.countDocuments({}),
    countBy(User, 'role'),
    User.countDocuments({ createdAt: inRange }),
    User.countDocuments({ createdAt: prevRange }),
    User.countDocuments({ lastActive: inRange }),
    User.countDocuments({ role: 'creator', isVerified: true }),
    User.countDocuments({ isEmailVerified: true }),
    User.countDocuments({ isFounder: true }),
    User.aggregate([{ $group: { _id: null, balance: { $sum: { $ifNull: ['$wallet.balance', 0] } }, escrow: { $sum: { $ifNull: ['$wallet.pendingBalance', 0] } }, pendingWithdrawal: { $sum: { $ifNull: ['$wallet.pendingWithdrawal', 0] } }, earnings: { $sum: { $ifNull: ['$totalEarnings', 0] } } } }]),
    revenueBetween(since, now),
    revenueBetween(prevSince, since),
    sumOf(Transaction, { type: 'payment', status: 'completed', createdAt: inRange }, '$amount'),
    sumOf(Transaction, { type: 'payment', status: 'completed', createdAt: prevRange }, '$amount'),
    countBy(Booking, 'status'),
    Booking.countDocuments({ createdAt: inRange }),
    Booking.countDocuments({ createdAt: prevRange }),
    countBy(Booking, 'paymentStatus'),
    countBy(Project, 'status'),
    sumOf(Transaction, { type: { $in: ['deposit', 'onramp'] }, status: 'completed', currency: 'USDC', createdAt: inRange }, '$amount'),
    sumOf(Transaction, { type: { $in: ['withdrawal', 'offramp'] }, status: 'completed', createdAt: inRange }, '$amount'),
    sumOf(Transaction, { type: 'refund', status: 'completed', createdAt: inRange }, '$amount'),
    sumOf(Transaction, { status: 'completed', networkFee: { $gt: 0 }, createdAt: inRange }, '$networkFee'),
    sumOf(Transaction, { type: 'network_fee', status: 'completed', createdAt: inRange }, '$amount'),
    countBy(Settlement, 'status'),
    sumOf(Settlement, { status: 'completed', createdAt: inRange }, '$platformFee'),
    countBy(WithdrawalTransaction, 'status'),
    countBy(FundingTransaction, 'status'),
    User.aggregate([{ $project: { n: { $size: { $ifNull: ['$services', []] } } } }, { $group: { _id: null, n: { $sum: '$n' }, creatorsPosting: { $sum: { $cond: [{ $gt: ['$n', 0] }, 1, 0] } } } }]),
    User.aggregate([{ $unwind: '$services' }, { $match: { 'services.createdAt': inRange } }, { $count: 'n' }]),
    PostView.countDocuments({ createdAt: inRange }),
    Message.countDocuments({ createdAt: inRange }),
    Review.aggregate([{ $group: { _id: null, n: { $sum: 1 }, avg: { $avg: '$rating' } } }]),
    ErrorLog.aggregate([{ $match: { lastAt: { $gte: new Date(Date.now() - 864e5) } } }, { $group: { _id: null, n: { $sum: '$count' } } }]),
    Transaction.countDocuments({ 'metadata.needsReview': true }),
    Booking.countDocuments({ status: 'disputed' })
  ]);

  const [signupSeries, gmvSeries, bookingSeries, revenueBookingSeries, revenueVerificationSeries] = await Promise.all([
    series(User, {}, 'createdAt', 1, range),
    series(Transaction, { type: 'payment', status: 'completed' }, 'createdAt', '$amount', range),
    series(Booking, {}, 'createdAt', 1, range),
    series(Booking, { paymentStatus: 'released' }, 'fundsReleasedAt', '$platformFee', range),
    series(Transaction, { type: 'verification', status: 'completed' }, 'createdAt', '$amount', range)
  ]);
  const revMap = new Map();
  for (const r of [...revenueBookingSeries, ...revenueVerificationSeries]) revMap.set(r.t, round2((revMap.get(r.t) || 0) + r.v));
  const revenueSeries = [...revMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([t, v]) => ({ t, v }));

  const [byCountry, byCategory, byProvider, onboarded, topCreators, topClients] = await Promise.all([
    User.aggregate([{ $group: { _id: { $ifNull: ['$location.country', { $ifNull: ['$countryCode', 'Not set'] }] }, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 10 }]),
    User.aggregate([{ $match: { role: 'creator' } }, { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } }, { $group: { _id: { $ifNull: ['$category', 'Not set'] }, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 10 }]),
    User.aggregate([{ $group: { _id: { $ifNull: ['$authProvider', 'local'] }, n: { $sum: 1 } } }]),
    User.countDocuments({ isOnboarded: true }),
    User.find({ role: 'creator', totalEarnings: { $gt: 0 } }).sort({ totalEarnings: -1 }).limit(5).select('firstName lastName email totalEarnings completedBookings').lean(),
    Transaction.aggregate([
      { $match: { type: 'payment', status: 'completed' } },
      { $group: { _id: '$user', spent: { $sum: { $add: ['$amount', { $ifNull: ['$networkFee', 0] }] } }, n: { $sum: 1 } } },
      { $sort: { spent: -1 } }, { $limit: 5 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u', pipeline: [{ $project: { firstName: 1, lastName: 1, email: 1 } }] } }
    ])
  ]);
  const countryName = (c) => (c && c.length === 2 ? (new Intl.DisplayNames(['en'], { type: 'region' }).of(c.toUpperCase()) || c) : c);
  const merge = (rows) => {
    const m = new Map();
    for (const r of rows) { const k = countryName(r._id) || 'Not set'; m.set(k, (m.get(k) || 0) + r.n); }
    return Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]));
  };

  const w = walletTotals[0] || {};
  res.json({
    success: true,
    data: {
      range: range.key,
      unit: range.key === '365d' || range.key === 'all' ? 'month' : 'day',
      users: {
        total: usersTotal, creators: usersByRole.creator || 0, clients: usersByRole.client || 0, admins: usersByRole.admin || 0,
        new: newUsers, newPrev: newUsersPrev, active: activeUsers, verifiedCreators, emailVerified, founders
      },
      money: {
        revenue: revenue.total, revenuePrev: revenuePrev.total, revenueBreakdown: revenue,
        platformFeesSentOnChain: platformFeesSent.total,
        gmv: gmv.total, gmvPrev: gmvPrev.total, payments: gmv.count,
        deposits: deposits.total, depositsCount: deposits.count,
        withdrawals: withdrawals.total, withdrawalsCount: withdrawals.count,
        refunds: refunds.total, refundsCount: refunds.count,
        networkFeesPaidByUsers: round6(networkFees.total + legacyNetworkFees.total),
        userBalances: round6(w.balance), escrowHeld: round6(w.escrow), pendingWithdrawals: round6(w.pendingWithdrawal), creatorEarnings: round6(w.earnings)
      },
      bookings: { byStatus: bookingsByStatus, byPayment: paymentsByStatus, new: bookingsNew, newPrev: bookingsNewPrev, disputesOpen },
      projects: { byStatus: projectsByStatus },
      audience: {
        countries: merge(byCountry),
        categories: Object.fromEntries(byCategory.map((r) => [r._id ? String(r._id).replace(/[_-]/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : 'Not set', r.n])),
        signIn: Object.fromEntries(byProvider.map((r) => [r._id === 'local' ? 'Email and password' : r._id === 'google' ? 'Google' : r._id, r.n])),
        onboarded
      },
      top: {
        creators: topCreators.map((u) => ({ id: u._id, name: fullName(u), email: u.email, earned: round6(u.totalEarnings), completed: u.completedBookings || 0 })),
        clients: topClients.map((r) => ({ id: r._id, name: fullName(r.u?.[0]), email: r.u?.[0]?.email, spent: round6(r.spent), payments: r.n }))
      },
      content: {
        posts: postsAgg[0]?.n || 0, creatorsPosting: postsAgg[0]?.creatorsPosting || 0, newPosts: postsNew[0]?.n || 0,
        views, messages, reviews: reviewsAgg[0]?.n || 0, rating: reviewsAgg[0]?.avg ? round2(reviewsAgg[0].avg) : null
      },
      ops: {
        settlements: settlementsByStatus, withdrawals: withdrawalsByStatus, funding: fundingByStatus,
        errors24h: errors24h[0]?.n || 0, transactionsNeedingReview: needsReview
      },
      series: { signups: signupSeries, gmv: gmvSeries, revenue: revenueSeries, bookings: bookingSeries }
    }
  });
}));

// ---------- Users ----------

const USER_LIST_FIELDS = 'firstName lastName email role avatar createdAt lastActive lastLogin isVerified isEmailVerified isActive isFounder authProvider countryCode location wallet.balance wallet.pendingBalance wallet.pendingWithdrawal totalEarnings completedBookings category';

router.get('/users', catchAsync(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const match = {};
  if (['creator', 'client', 'admin'].includes(req.query.role)) match.role = req.query.role;
  if (req.query.filter === 'verified') match.isVerified = true;
  if (req.query.filter === 'unverified_email') match.isEmailVerified = { $ne: true };
  if (req.query.filter === 'with_balance') match['wallet.balance'] = { $gt: 0 };
  if (req.query.filter === 'new') match.createdAt = { $gte: new Date(Date.now() - 7 * 864e5) };
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const or = [{ firstName: rx }, { lastName: rx }, { email: rx }];
    if (oid(q)) or.push({ _id: oid(q) });
    match.$or = or;
  }
  const SORTS = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, balance: { 'wallet.balance': -1 }, active: { lastActive: -1 }, earnings: { totalEarnings: -1 } };
  const sort = SORTS[req.query.sort] || SORTS.newest;
  const [rows, total] = await Promise.all([
    User.find(match).select(USER_LIST_FIELDS + ' services').sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(match)
  ]);
  res.json({
    success: true,
    data: {
      total, page, limit,
      users: rows.map((u) => ({
        id: u._id, name: fullName(u), email: u.email, role: u.role, avatar: u.avatar, createdAt: u.createdAt,
        lastActive: u.lastActive || u.lastLogin || null, isVerified: !!u.isVerified, isEmailVerified: !!u.isEmailVerified,
        isActive: u.isActive !== false, isFounder: !!u.isFounder, authProvider: u.authProvider || 'local',
        country: u.location?.country || u.countryCode || '', posts: (u.services || []).length,
        balance: round6(u.wallet?.balance), escrow: round6(u.wallet?.pendingBalance), pendingWithdrawal: round6(u.wallet?.pendingWithdrawal),
        earnings: round6(u.totalEarnings), completedBookings: u.completedBookings || 0
      }))
    }
  });
}));

router.get('/users/:id', catchAsync(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return res.status(404).json({ success: false, error: 'User not found' });
  const u = await User.findById(id).select(USER_LIST_FIELDS + ' bio phoneNumber services._id services.title services.createdAt services.images services.likes services.comments rating verificationSubscription lastLogin seoSlug isOnboarded profileCompletion').lean();
  if (!u) return res.status(404).json({ success: false, error: 'User not found' });
  const ledgerService = require('../services/ledgerService');
  const postIds = (u.services || []).map((x) => x._id).filter(Boolean);
  const [projectsPosted, applications, reviewsReceived, reviewsGiven, postViews] = await Promise.all([
    Project.find({ clientId: id }).sort({ createdAt: -1 }).limit(20).select('title status paymentStatus budget acceptedAmount applicationsCount createdAt').lean(),
    Application.find({ creatorId: id }).sort({ createdAt: -1 }).limit(20).select('projectId status proposedBudget createdAt').populate('projectId', 'title').lean(),
    Review.find({ creator: id }).sort({ createdAt: -1 }).limit(20).select('rating comment reviewer createdAt').populate('reviewer', 'firstName lastName').lean(),
    Review.countDocuments({ reviewer: id }),
    postIds.length ? PostView.aggregate([{ $match: { post: { $in: postIds } } }, { $group: { _id: '$post', n: { $sum: 1 } } }]) : []
  ]);
  const viewsByPost = new Map(postViews.map((r) => [String(r._id), r.n]));
  const [ledger, bookings, transactions, withdrawals, deposits, wallet, settlements, messagesSent] = await Promise.all([
    ledgerService.calculateAuthoritativeBalance(id),
    Booking.find({ $or: [{ client: id }, { creator: id }] }).sort({ createdAt: -1 }).limit(30)
      .select('bookingId serviceTitle amount networkFee platformFee creatorAmount status paymentStatus client creator createdAt').populate('client creator', 'firstName lastName email').lean(),
    Transaction.find({ user: id }).sort({ createdAt: -1 }).limit(60).select('transactionId type amount networkFee currency status description reference createdAt metadata.needsReview').lean(),
    WithdrawalTransaction.find({ user: id }).sort({ createdAt: -1 }).limit(20).select('reference amountUsdc networkFeeUsdc destinationAmount destinationCurrency status failureReason beneficiary.bankName createdAt').lean(),
    FundingTransaction.find({ user: id }).sort({ createdAt: -1 }).limit(20).select('reference fiatAmount fiatCurrency quotedUsdcAmount status isCredited createdAt').lean(),
    SwitchWallet.findOne({ user: id }).select('solanaAddress').lean(),
    Settlement.find({ $or: [{ client: id }, { creator: id }] }).sort({ createdAt: -1 }).limit(20).select('kind amount creatorAmount platformFee networkFee status lastError createdAt').lean(),
    Message.countDocuments({ senderId: id })
  ]);
  const stored = round6(u.wallet?.balance);
  res.json({
    success: true,
    data: {
      user: {
        id: u._id, name: fullName(u), email: u.email, role: u.role, avatar: u.avatar, bio: u.bio, phone: u.phoneNumber,
        createdAt: u.createdAt, lastActive: u.lastActive || null, lastLogin: u.lastLogin || null,
        isVerified: !!u.isVerified, isEmailVerified: !!u.isEmailVerified, isActive: u.isActive !== false, isFounder: !!u.isFounder,
        authProvider: u.authProvider || 'local', country: u.location?.country || u.countryCode || '', city: u.location?.city || '',
        category: u.category, slug: u.seoSlug, rating: u.rating, verificationExpires: u.verificationSubscription?.expiresAt || null,
        verificationPlan: u.verificationSubscription?.source === 'paid' ? (u.verificationSubscription?.plan || 'monthly') : (u.verificationSubscription?.source || null),
        verificationAutoRenew: u.verificationSubscription?.autoRenew === true,
        posts: (u.services || []).map((s) => ({ id: s._id, title: s.title, createdAt: s.createdAt, media: (s.images || []).length, likes: (s.likes || []).length, comments: (s.comments || []).length, views: viewsByPost.get(String(s._id)) || 0 })),
        messagesSent, isOnboarded: u.isOnboarded !== false, profileCompletion: typeof u.profileCompletion === 'number' ? u.profileCompletion : u.profileCompletion?.percentage ?? null,
        solanaAddress: wallet?.solanaAddress || null
      },
      wallet: {
        balance: stored, escrow: round6(u.wallet?.pendingBalance), pendingWithdrawal: round6(u.wallet?.pendingWithdrawal), earnings: round6(u.totalEarnings),
        ledgerBalance: ledger.calculatedBalance, ledgerCredits: ledger.totalCredits, ledgerDebits: ledger.totalDebits,
        matchesLedger: Math.abs(round2(stored) - ledger.calculatedBalance) < 0.01
      },
      bookings: bookings.map((b) => ({
        id: b._id, bookingId: b.bookingId, title: b.serviceTitle, amount: b.amount, networkFee: b.networkFee || 0, platformFee: b.platformFee,
        status: b.status, paymentStatus: b.paymentStatus, createdAt: b.createdAt,
        side: String(b.client?._id) === String(id) ? 'client' : 'creator',
        other: String(b.client?._id) === String(id) ? fullName(b.creator) : fullName(b.client)
      })),
      transactions, withdrawals, deposits, settlements,
      projects: projectsPosted.map((p) => ({ id: p._id, title: p.title, status: p.status, paymentStatus: p.paymentStatus, budget: p.acceptedAmount || p.budget?.max || p.budget?.min || 0, applicants: p.applicationsCount || 0, createdAt: p.createdAt })),
      applications: applications.map((a) => ({ id: a._id, project: a.projectId?.title || 'Removed', status: a.status, amount: a.proposedBudget?.amount || 0, createdAt: a.createdAt })),
      reviews: { given: reviewsGiven, received: reviewsReceived.map((r) => ({ id: r._id, rating: r.rating, comment: r.comment, by: fullName(r.reviewer), createdAt: r.createdAt })) }
    }
  });
}));

// ---------- Bookings ----------

router.get('/bookings', catchAsync(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const match = {};
  if (req.query.status) match.status = String(req.query.status);
  if (req.query.payment) match.paymentStatus = String(req.query.payment);
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) match.$or = [{ bookingId: new RegExp(escapeRegex(q), 'i') }, { serviceTitle: new RegExp(escapeRegex(q), 'i') }];
  const [rows, total, totals] = await Promise.all([
    Booking.find(match).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .select('bookingId serviceTitle category amount networkFee platformFee creatorAmount status paymentStatus client creator createdAt endDate disputeReason fundsReleasedAt')
      .populate('client creator', 'firstName lastName email').lean(),
    Booking.countDocuments(match),
    Booking.aggregate([{ $match: match }, { $group: { _id: null, amount: { $sum: '$amount' }, fees: { $sum: '$platformFee' } } }])
  ]);
  res.json({
    success: true,
    data: {
      total, page, limit, sumAmount: round6(totals[0]?.amount), sumFees: round6(totals[0]?.fees),
      bookings: rows.map((b) => ({
        id: b._id, bookingId: b.bookingId, title: b.serviceTitle, category: b.category, amount: b.amount, networkFee: b.networkFee || 0,
        platformFee: b.platformFee, creatorAmount: b.creatorAmount, status: b.status, paymentStatus: b.paymentStatus,
        client: { id: b.client?._id, name: fullName(b.client), email: b.client?.email },
        creator: { id: b.creator?._id, name: fullName(b.creator), email: b.creator?.email },
        createdAt: b.createdAt, dueAt: b.endDate, releasedAt: b.fundsReleasedAt, disputeReason: b.disputeReason
      }))
    }
  });
}));

// ---------- Opportunities (projects) ----------

router.get('/projects', catchAsync(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const match = {};
  if (req.query.status) match.status = String(req.query.status);
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) match.title = new RegExp(escapeRegex(q), 'i');
  const [rows, total] = await Promise.all([
    Project.find(match).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .select('title category status paymentStatus budget acceptedAmount platformFee networkFee applicationsCount viewsCount clientId selectedCreatorId deadline createdAt')
      .populate('clientId selectedCreatorId', 'firstName lastName email').lean(),
    Project.countDocuments(match)
  ]);
  res.json({
    success: true,
    data: {
      total, page, limit,
      projects: rows.map((p) => ({
        id: p._id, title: p.title, category: p.category, status: p.status, paymentStatus: p.paymentStatus,
        budget: p.budget ? `${p.budget.min ?? ''}${p.budget.max ? `–${p.budget.max}` : ''} ${p.budget.currency || 'USDC'}`.trim() : '—',
        accepted: p.acceptedAmount || 0, platformFee: p.platformFee || 0, applicants: p.applicationsCount || 0, views: p.viewsCount || 0,
        client: { id: p.clientId?._id, name: fullName(p.clientId), email: p.clientId?.email },
        creator: p.selectedCreatorId ? { id: p.selectedCreatorId._id, name: fullName(p.selectedCreatorId) } : null,
        deadline: p.deadline, createdAt: p.createdAt
      }))
    }
  });
}));

// ---------- Content: posts and reviews ----------

router.get('/content', catchAsync(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 25;
  const sortKey = req.query.sort === 'likes' ? 'likes' : req.query.sort === 'comments' ? 'comments' : 'createdAt';
  const base = [
    { $match: { 'services.0': { $exists: true } } },
    { $unwind: '$services' },
    { $project: {
      creatorId: '$_id', firstName: 1, lastName: 1, email: 1,
      id: '$services._id', title: '$services.title', createdAt: '$services.createdAt',
      media: { $size: { $ifNull: ['$services.images', []] } },
      likes: { $size: { $ifNull: ['$services.likes', []] } },
      comments: { $size: { $ifNull: ['$services.comments', []] } }
    } }
  ];
  const [rows, totalAgg, reviews] = await Promise.all([
    User.aggregate([...base, { $sort: { [sortKey]: -1, createdAt: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }]),
    User.aggregate([...base, { $count: 'n' }]),
    Review.find({}).sort({ createdAt: -1 }).limit(50).select('rating comment reviewer creator isFlagged createdAt').populate('reviewer creator', 'firstName lastName').lean()
  ]);
  const views = rows.length ? await PostView.aggregate([{ $match: { post: { $in: rows.map((r) => r.id) } } }, { $group: { _id: '$post', n: { $sum: 1 } } }]) : [];
  const viewMap = new Map(views.map((v) => [String(v._id), v.n]));
  res.json({
    success: true,
    data: {
      total: totalAgg[0]?.n || 0, page, limit,
      posts: rows.map((r) => ({ id: r.id, title: r.title, createdAt: r.createdAt, media: r.media, likes: r.likes, comments: r.comments, views: viewMap.get(String(r.id)) || 0, creator: { id: r.creatorId, name: fullName(r), email: r.email } })),
      reviews: reviews.map((r) => ({ id: r._id, rating: r.rating, comment: r.comment, flagged: !!r.isFlagged, createdAt: r.createdAt, by: { id: r.reviewer?._id, name: fullName(r.reviewer) }, about: { id: r.creator?._id, name: fullName(r.creator) } }))
    }
  });
}));

// ---------- Money ----------

router.get('/transactions', catchAsync(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
  const match = {};
  if (req.query.type) match.type = String(req.query.type);
  if (req.query.status) match.status = String(req.query.status);
  if (req.query.review === '1') match['metadata.needsReview'] = true;
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) match.$or = [{ transactionId: new RegExp(escapeRegex(q), 'i') }, { reference: new RegExp(escapeRegex(q), 'i') }];
  const [rows, total, sum] = await Promise.all([
    Transaction.find(match).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .select('transactionId user type amount networkFee currency status description reference createdAt metadata.needsReview metadata.reviewReason')
      .populate('user', 'firstName lastName email').lean(),
    Transaction.countDocuments(match),
    Transaction.aggregate([{ $match: match }, { $group: { _id: null, amount: { $sum: '$amount' }, fees: { $sum: { $ifNull: ['$networkFee', 0] } } } }])
  ]);
  res.json({
    success: true,
    data: {
      total, page, limit, sumAmount: round6(sum[0]?.amount), sumNetworkFees: round6(sum[0]?.fees),
      transactions: rows.map((t) => ({
        id: t._id, transactionId: t.transactionId, type: t.type, amount: t.amount, networkFee: t.networkFee || 0, currency: t.currency,
        status: t.status, description: t.description, reference: t.reference, createdAt: t.createdAt,
        needsReview: !!t.metadata?.needsReview, reviewReason: t.metadata?.reviewReason,
        user: { id: t.user?._id, name: fullName(t.user), email: t.user?.email }
      }))
    }
  });
}));

router.get('/withdrawals', catchAsync(async (req, res) => {
  const match = req.query.status ? { status: String(req.query.status) } : {};
  const [bank, solana] = await Promise.all([
    WithdrawalTransaction.find(match).sort({ createdAt: -1 }).limit(100)
      .select('reference user amountUsdc networkFeeUsdc destinationAmount destinationCurrency payoutChannel status switchStatus failureReason beneficiary.bankName beneficiary.accountName createdAt completedAt')
      .populate('user', 'firstName lastName email').lean(),
    Transaction.find({ type: 'withdrawal', 'metadata.provider': 'switch_wallet', ...(req.query.status ? { status: String(req.query.status) } : {}) })
      .sort({ createdAt: -1 }).limit(100).select('transactionId user amount networkFee status toAddress createdAt').populate('user', 'firstName lastName email').lean()
  ]);
  res.json({
    success: true,
    data: {
      withdrawals: [
        ...bank.map((w) => ({
          id: w._id, kind: 'bank', reference: w.reference, amount: w.amountUsdc, networkFee: w.networkFeeUsdc || 0,
          payout: w.destinationAmount ? `${Number(w.destinationAmount).toLocaleString('en-US')} ${w.destinationCurrency || ''}`.trim() : '',
          destination: [w.beneficiary?.bankName, w.beneficiary?.accountName].filter(Boolean).join(' · '),
          status: w.status, providerStatus: w.switchStatus, failureReason: w.failureReason, createdAt: w.createdAt,
          user: { id: w.user?._id, name: fullName(w.user), email: w.user?.email }
        })),
        ...solana.map((t) => ({
          id: t._id, kind: 'solana', reference: t.transactionId, amount: t.amount, networkFee: t.networkFee || 0, payout: `${t.amount} USDC`,
          destination: t.toAddress ? `${t.toAddress.slice(0, 4)}…${t.toAddress.slice(-4)}` : '', status: t.status, createdAt: t.createdAt,
          user: { id: t.user?._id, name: fullName(t.user), email: t.user?.email }
        }))
      ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    }
  });
}));

router.get('/deposits', catchAsync(async (req, res) => {
  const [fiat, chain] = await Promise.all([
    FundingTransaction.find(req.query.status ? { status: String(req.query.status) } : {}).sort({ createdAt: -1 }).limit(100)
      .select('reference user fiatAmount fiatCurrency quotedUsdcAmount channel status isCredited createdAt').populate('user', 'firstName lastName email').lean(),
    SolanaDeposit.find({}).sort({ createdAt: -1 }).limit(100)
      .select('signature user amountUsdc status isCredited fromAddress createdAt errorReason').populate('user', 'firstName lastName email').lean()
  ]);
  res.json({
    success: true,
    data: {
      deposits: [
        ...fiat.map((f) => ({
          id: f._id, kind: 'bank', reference: f.reference, amount: f.quotedUsdcAmount, paid: f.fiatAmount ? `${Number(f.fiatAmount).toLocaleString('en-US')} ${f.fiatCurrency || ''}`.trim() : '',
          status: f.status, credited: !!f.isCredited, createdAt: f.createdAt, user: { id: f.user?._id, name: fullName(f.user), email: f.user?.email }
        })),
        ...chain.map((d) => ({
          id: d._id, kind: 'solana', reference: d.signature, amount: d.amountUsdc, paid: `${d.amountUsdc} USDC`,
          status: d.status, credited: !!d.isCredited, note: d.errorReason, createdAt: d.createdAt, user: { id: d.user?._id, name: fullName(d.user), email: d.user?.email }
        }))
      ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    }
  });
}));

router.get('/settlements', catchAsync(async (req, res) => {
  const match = req.query.status ? { status: String(req.query.status) } : {};
  const rows = await Settlement.find(match).sort({ createdAt: -1 }).limit(150)
    .select('kind ref client creator amount creatorAmount platformFee networkFee status attempts lastError createdAt creatorTransfer feeTransfer')
    .populate('client creator', 'firstName lastName email').lean();
  res.json({
    success: true,
    data: {
      settlements: rows.map((s) => ({
        id: s._id, kind: s.kind, amount: s.amount, creatorAmount: s.creatorAmount, platformFee: s.platformFee, networkFee: s.networkFee || 0,
        status: s.status, attempts: s.attempts, lastError: s.lastError, createdAt: s.createdAt,
        creatorHash: s.creatorTransfer?.hash || null, feeHash: s.feeTransfer?.hash || null,
        client: { id: s.client?._id, name: fullName(s.client) }, creator: { id: s.creator?._id, name: fullName(s.creator) }
      }))
    }
  });
}));

// ---------- Activity (what the admin emails used to say) ----------

router.get('/activity', catchAsync(async (req, res) => {
  const limit = 80;
  const [users, bookings, payments, disputes, withdrawals, deposits, verifications, releases] = await Promise.all([
    User.find({}).sort({ createdAt: -1 }).limit(limit).select('firstName lastName email role createdAt').lean(),
    Booking.find({}).sort({ createdAt: -1 }).limit(limit).select('bookingId serviceTitle amount client creator createdAt').populate('client creator', 'firstName lastName').lean(),
    Transaction.find({ type: 'payment', status: 'completed' }).sort({ createdAt: -1 }).limit(limit).select('amount networkFee description user createdAt').populate('user', 'firstName lastName').lean(),
    Booking.find({ disputedAt: { $ne: null } }).sort({ disputedAt: -1 }).limit(limit).select('bookingId serviceTitle disputeReason disputedAt client').populate('client', 'firstName lastName').lean(),
    Transaction.find({ type: 'withdrawal' }).sort({ createdAt: -1 }).limit(limit).select('amount networkFee status user createdAt').populate('user', 'firstName lastName').lean(),
    Transaction.find({ type: { $in: ['deposit', 'onramp'] }, status: 'completed' }).sort({ createdAt: -1 }).limit(limit).select('amount currency user createdAt').populate('user', 'firstName lastName').lean(),
    Transaction.find({ type: 'verification', status: 'completed' }).sort({ createdAt: -1 }).limit(limit).select('amount user createdAt').populate('user', 'firstName lastName').lean(),
    Booking.find({ paymentStatus: 'released' }).sort({ fundsReleasedAt: -1 }).limit(limit).select('bookingId serviceTitle amount platformFee fundsReleasedAt updatedAt creator').populate('creator', 'firstName lastName').lean()
  ]);
  const [projects, applications, reviews, posts] = await Promise.all([
    Project.find({}).sort({ createdAt: -1 }).limit(limit).select('title budget clientId createdAt').populate('clientId', 'firstName lastName').lean(),
    Application.find({}).sort({ createdAt: -1 }).limit(limit).select('projectId creatorId proposedBudget createdAt').populate('projectId', 'title').populate('creatorId', 'firstName lastName').lean(),
    Review.find({}).sort({ createdAt: -1 }).limit(limit).select('rating reviewer creator createdAt').populate('reviewer creator', 'firstName lastName').lean(),
    User.aggregate([{ $match: { 'services.0': { $exists: true } } }, { $unwind: '$services' }, { $sort: { 'services.createdAt': -1 } }, { $limit: limit },
      { $project: { firstName: 1, lastName: 1, email: 1, title: '$services.title', createdAt: '$services.createdAt' } }])
  ]);
  const ev = [
    ...users.map((u) => ({ kind: 'signup', at: u.createdAt, title: `${fullName(u)} joined`, detail: `${u.role === 'creator' ? 'Creator' : 'Client'} · ${u.email}`, userId: u._id })),
    ...bookings.map((b) => ({ kind: 'booking', at: b.createdAt, title: `${fullName(b.client)} booked ${fullName(b.creator)}`, detail: `${b.serviceTitle} · ${b.amount} USDC`, bookingId: b.bookingId })),
    ...payments.map((t) => ({ kind: 'payment', at: t.createdAt, title: `${fullName(t.user)} paid into escrow`, detail: `${round6(t.amount + (t.networkFee || 0))} USDC${t.networkFee ? ` (incl. ${t.networkFee} network fee)` : ''}`, userId: t.user?._id })),
    ...releases.map((b) => ({ kind: 'release', at: b.fundsReleasedAt || b.updatedAt, title: `Payment released to ${fullName(b.creator)}`, detail: `${b.serviceTitle} · ${b.amount} USDC · MyArteLab fee ${b.platformFee} USDC`, bookingId: b.bookingId })),
    ...disputes.map((b) => ({ kind: 'dispute', at: b.disputedAt, title: `${fullName(b.client)} opened a dispute`, detail: `${b.serviceTitle} · ${b.disputeReason || ''}`, bookingId: b.bookingId })),
    ...withdrawals.map((t) => ({ kind: 'withdrawal', at: t.createdAt, title: `${fullName(t.user)} withdrew`, detail: `${t.amount} USDC · ${t.status}`, userId: t.user?._id })),
    ...deposits.map((t) => ({ kind: 'deposit', at: t.createdAt, title: `${fullName(t.user)} added funds`, detail: `${t.amount} ${t.currency || 'USDC'}`, userId: t.user?._id })),
    ...projects.map((p) => ({ kind: 'project', at: p.createdAt, title: `${fullName(p.clientId)} posted an opportunity`, detail: `${p.title}${p.budget?.max ? ` · up to ${p.budget.max} ${p.budget.currency || 'USDC'}` : ''}`, userId: p.clientId?._id })),
    ...applications.map((a) => ({ kind: 'application', at: a.createdAt, title: `${fullName(a.creatorId)} applied`, detail: `${a.projectId?.title || 'Opportunity'} · ${a.proposedBudget?.amount ?? ''} ${a.proposedBudget?.currency || 'USDC'}`, userId: a.creatorId?._id })),
    ...reviews.map((r) => ({ kind: 'review', at: r.createdAt, title: `${fullName(r.reviewer)} reviewed ${fullName(r.creator)}`, detail: `${r.rating} out of 5`, userId: r.creator?._id })),
    ...posts.map((p) => ({ kind: 'post', at: p.createdAt, title: `${fullName(p)} posted`, detail: p.title || '', userId: p._id })),
    ...verifications.map((t) => ({ kind: 'verification', at: t.createdAt, title: `${fullName(t.user)} got verified`, detail: `${t.amount} USDC`, userId: t.user?._id }))
  ].filter((e) => e.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 200);
  res.json({ success: true, data: { events: ev } });
}));

// ---------- Health: anything that doesn't add up ----------

router.get('/health', catchAsync(async (req, res) => {
  const dayAgo = new Date(Date.now() - 864e5);
  // Ledger per user in one pass: credits minus debits (each debit includes its own network fee).
  const CREDIT = ['deposit', 'earning', 'bonus', 'onramp', 'refund', 'transfer_in'];
  const DEBIT = ['withdrawal', 'payment', 'escrow', 'verification', 'offramp', 'platform_fee', 'transfer_out', 'network_fee', 'adjustment'];
  const ledgerRows = await Transaction.aggregate([
    { $match: { status: 'completed', $or: [{ currency: 'USDC' }, { currency: 'usdc' }, { currency: null }] } },
    { $group: {
      _id: '$user',
      credits: { $sum: { $cond: [{ $in: ['$type', CREDIT] }, '$amount', 0] } },
      debits: { $sum: { $cond: [{ $in: ['$type', DEBIT] }, { $add: ['$amount', { $ifNull: ['$networkFee', 0] }] }, 0] } }
    } }
  ]);
  const ledgerByUser = new Map(ledgerRows.map((r) => [String(r._id), Math.max(0, round2(r.credits - r.debits))]));
  const usersWithMoney = await User.find({ $or: [{ 'wallet.balance': { $ne: 0 } }, { _id: { $in: ledgerRows.map((r) => r._id) } }] })
    .select('firstName lastName email wallet.balance wallet.pendingBalance').lean();
  const balanceMismatches = usersWithMoney
    .map((u) => ({ id: u._id, name: fullName(u), email: u.email, stored: round6(u.wallet?.balance), ledger: ledgerByUser.get(String(u._id)) ?? 0 }))
    .filter((r) => Math.abs(round2(r.stored) - r.ledger) >= 0.01)
    .map((r) => ({ ...r, difference: round6(r.stored - r.ledger) }))
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference));

  // Escrow held per client vs paid bookings/projects still in escrow.
  const [heldBookings, heldProjects] = await Promise.all([
    Booking.aggregate([{ $match: { paymentStatus: 'paid', status: { $in: HELD_BOOKING_STATUSES } } }, { $group: { _id: '$client', held: { $sum: { $add: ['$amount', { $ifNull: ['$networkFee', 0] }] } }, n: { $sum: 1 } } }]),
    Project.aggregate([{ $match: { paymentStatus: 'paid', status: { $in: ['in_progress', 'delivered'] } } }, { $group: { _id: '$clientId', held: { $sum: { $add: [{ $ifNull: ['$acceptedAmount', 0] }, { $ifNull: ['$networkFee', 0] }] } }, n: { $sum: 1 } } }])
  ]);
  const expected = new Map();
  for (const r of [...heldBookings, ...heldProjects]) expected.set(String(r._id), round6((expected.get(String(r._id)) || 0) + r.held));
  const escrowUsers = await User.find({ $or: [{ 'wallet.pendingBalance': { $gt: 0 } }, { _id: { $in: [...expected.keys()].map(oid).filter(Boolean) } }] })
    .select('firstName lastName email wallet.pendingBalance').lean();
  const escrowMismatches = escrowUsers
    .map((u) => ({ id: u._id, name: fullName(u), email: u.email, stored: round6(u.wallet?.pendingBalance), expected: expected.get(String(u._id)) || 0 }))
    .filter((r) => Math.abs(r.stored - r.expected) >= 0.01)
    .map((r) => ({ ...r, difference: round6(r.stored - r.expected) }));

  const [negative, settlementsStuck, withdrawalsStuck, depositsStuck, reviewTx, disputes, errors] = await Promise.all([
    User.find({ $or: [{ 'wallet.balance': { $lt: 0 } }, { 'wallet.pendingBalance': { $lt: 0 } }, { 'wallet.pendingWithdrawal': { $lt: 0 } }] }).select('firstName lastName email wallet').lean(),
    Settlement.find({ $or: [{ status: { $in: ['failed', 'needs_review'] } }, { status: { $in: ['pending', 'processing', 'creator_sent'] }, createdAt: { $lt: dayAgo } }] })
      .select('kind amount platformFee status attempts lastError createdAt client').populate('client', 'firstName lastName').lean(),
    WithdrawalTransaction.find({ status: { $in: ['reserved', 'processing'] }, createdAt: { $lt: dayAgo } }).select('reference amountUsdc status switchStatus createdAt user').populate('user', 'firstName lastName email').lean(),
    FundingTransaction.find({ status: 'completed', isCredited: { $ne: true } }).select('reference quotedUsdcAmount status createdAt user').populate('user', 'firstName lastName email').lean(),
    Transaction.find({ 'metadata.needsReview': true }).select('transactionId type amount status metadata.reviewReason createdAt user').populate('user', 'firstName lastName email').lean(),
    Booking.find({ status: 'disputed' }).select('bookingId serviceTitle amount disputeReason disputedAt client creator').populate('client creator', 'firstName lastName').lean(),
    ErrorLog.find({}).sort({ lastAt: -1 }).limit(100).lean()
  ]);

  res.json({
    success: true,
    data: {
      balanceMismatches,
      escrowMismatches,
      negativeBalances: negative.map((u) => ({ id: u._id, name: fullName(u), email: u.email, balance: u.wallet?.balance, escrow: u.wallet?.pendingBalance, pendingWithdrawal: u.wallet?.pendingWithdrawal })),
      settlements: settlementsStuck.map((s) => ({ id: s._id, kind: s.kind, amount: s.amount, platformFee: s.platformFee, status: s.status, attempts: s.attempts, lastError: s.lastError, createdAt: s.createdAt, client: fullName(s.client) })),
      withdrawalsStuck: withdrawalsStuck.map((w) => ({ id: w._id, reference: w.reference, amount: w.amountUsdc, status: w.status, providerStatus: w.switchStatus, createdAt: w.createdAt, user: { id: w.user?._id, name: fullName(w.user), email: w.user?.email } })),
      depositsNotCredited: depositsStuck.map((d) => ({ id: d._id, reference: d.reference, amount: d.quotedUsdcAmount, createdAt: d.createdAt, user: { id: d.user?._id, name: fullName(d.user), email: d.user?.email } })),
      transactionsNeedingReview: reviewTx.map((t) => ({ id: t._id, transactionId: t.transactionId, type: t.type, amount: t.amount, status: t.status, reason: t.metadata?.reviewReason, createdAt: t.createdAt, user: { id: t.user?._id, name: fullName(t.user), email: t.user?.email } })),
      disputes: disputes.map((b) => ({ id: b._id, bookingId: b.bookingId, title: b.serviceTitle, amount: b.amount, reason: b.disputeReason, at: b.disputedAt, client: fullName(b.client), creator: fullName(b.creator) })),
      errors: errors.map((e) => ({ id: e._id, message: e.message, method: e.method, path: e.path, statusCode: e.statusCode, count: e.count, firstAt: e.firstAt, lastAt: e.lastAt, stack: e.stack }))
    }
  });
}));

// A server error that has been fixed: remove it from the list (it comes back if it happens again).
router.post('/errors/:id/resolve', catchAsync(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return res.status(404).json({ success: false, error: 'Not found' });
  await ErrorLog.deleteOne({ _id: id });
  res.json({ success: true });
}));

// ---------- Support desk ----------

const ACTIVE_TICKET = ['open', 'in_progress', 'awaiting_user'];
const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2, low: 3 };
const ticketUser = (u) => (u ? { id: u._id, name: fullName(u), email: u.email, role: u.role, avatar: u.avatar } : { id: null, name: 'Deleted user' });
const ticketRow = (t) => {
  const visible = (t.messages || []).filter((m) => !m.internal && m.author !== 'system');
  const last = visible[visible.length - 1];
  return {
    ticketId: t.ticketId, subject: t.subject, category: t.category, status: t.status, priority: t.priority,
    reference: t.reference || '', unread: !!t.supportUnread, user: ticketUser(t.user),
    preview: last ? last.body.slice(0, 160) : '', lastAuthor: last?.author || 'user', replies: visible.length,
    createdAt: t.createdAt, lastMessageAt: t.lastMessageAt, firstResponseAt: t.firstResponseAt, resolvedAt: t.resolvedAt,
    rating: t.feedback?.rating || null
  };
};

router.get('/support', catchAsync(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const view = String(req.query.view || 'active');
  const match = {};
  if (view === 'active') match.status = { $in: ACTIVE_TICKET };
  else if (SupportTicket.STATUSES.includes(view)) match.status = view;
  if (SupportTicket.PRIORITIES.includes(String(req.query.priority))) match.priority = String(req.query.priority);
  if (SupportTicket.CATEGORIES.includes(String(req.query.category))) match.category = String(req.query.category);
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const users = await User.find({ $or: [{ email: rx }, { firstName: rx }, { lastName: rx }] }).select('_id').limit(50).lean();
    match.$or = [{ ticketId: rx }, { subject: rx }, { reference: rx }, { user: { $in: users.map((u) => u._id) } }];
  }
  const [rows, total, byStatus, unread, rated, responded] = await Promise.all([
    SupportTicket.find(match).sort({ supportUnread: -1, lastMessageAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('user', 'firstName lastName email role avatar').lean(),
    SupportTicket.countDocuments(match),
    countBy(SupportTicket, 'status'),
    SupportTicket.countDocuments({ supportUnread: true, status: { $in: ACTIVE_TICKET } }),
    SupportTicket.aggregate([{ $match: { 'feedback.rating': { $gte: 1 } } }, { $group: { _id: null, avg: { $avg: '$feedback.rating' }, n: { $sum: 1 } } }]),
    SupportTicket.aggregate([{ $match: { firstResponseAt: { $ne: null } } }, { $group: { _id: null, avg: { $avg: { $subtract: ['$firstResponseAt', '$createdAt'] } } } }])
  ]);
  const counts = { open: 0, in_progress: 0, awaiting_user: 0, resolved: 0, closed: 0, ...byStatus };
  rows.sort((a, b) => (b.supportUnread - a.supportUnread) || (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) || (new Date(b.lastMessageAt) - new Date(a.lastMessageAt)));
  res.json({
    success: true,
    data: {
      total, page, limit, tickets: rows.map(ticketRow),
      counts: { ...counts, active: counts.open + counts.in_progress + counts.awaiting_user, unread },
      satisfaction: rated[0] ? { average: Math.round(rated[0].avg * 10) / 10, ratings: rated[0].n } : null,
      firstResponseMinutes: responded[0] ? Math.round(responded[0].avg / 60000) : null
    }
  });
}));

const findTicket = (id) => SupportTicket.findOne({ ticketId: String(id || '').toUpperCase() });
const ticketDetail = async (ticket) => {
  await ticket.populate('user', 'firstName lastName email role avatar createdAt isVerified');
  const others = await SupportTicket.find({ user: ticket.user?._id, _id: { $ne: ticket._id } }).sort({ createdAt: -1 }).limit(10)
    .select('ticketId subject status createdAt').lean();
  return {
    ...ticketRow(ticket.toObject()),
    user: { ...ticketUser(ticket.user), joinedAt: ticket.user?.createdAt, verified: !!ticket.user?.isVerified },
    feedback: ticket.feedback?.rating ? { rating: ticket.feedback.rating, comment: ticket.feedback.comment || '', at: ticket.feedback.at } : null,
    closedAt: ticket.closedAt,
    messages: ticket.messages.map((m) => ({ id: m._id, author: m.author, internal: !!m.internal, body: m.body, createdAt: m.createdAt })),
    otherTickets: others.map((o) => ({ ticketId: o.ticketId, subject: o.subject, status: o.status, createdAt: o.createdAt }))
  };
};

router.get('/support/:ticketId', catchAsync(async (req, res) => {
  const ticket = await findTicket(req.params.ticketId);
  if (!ticket) return res.status(404).json({ success: false, error: 'Ticket not found.' });
  if (ticket.supportUnread) {
    ticket.supportUnread = false;
    await ticket.save();
  }
  res.json({ success: true, data: { ticket: await ticketDetail(ticket) } });
}));

router.post('/support/:ticketId/reply', catchAsync(async (req, res) => {
  const body = support.clean(req.body.body, 5000);
  if (!body) return res.status(400).json({ success: false, error: 'Write a reply.' });
  const next = String(req.body.status || 'awaiting_user');
  if (!['in_progress', 'awaiting_user', 'resolved'].includes(next)) return res.status(400).json({ success: false, error: 'Unknown status.' });
  const ticket = await findTicket(req.params.ticketId);
  if (!ticket) return res.status(404).json({ success: false, error: 'Ticket not found.' });
  if (ticket.status === 'closed') return res.status(409).json({ success: false, error: 'This ticket is closed.' });
  const now = new Date();
  ticket.messages.push({ author: 'support', body, createdAt: now });
  ticket.status = next;
  if (next === 'resolved') ticket.resolvedAt = now;
  if (!ticket.firstResponseAt) ticket.firstResponseAt = now;
  ticket.userUnread = true;
  ticket.supportUnread = false;
  ticket.lastMessageAt = now;
  await ticket.save();
  await ticket.populate('user', 'firstName lastName email role avatar createdAt isVerified');
  const resolved = next === 'resolved';
  await Promise.all([
    support.notifyUser(ticket, resolved ? `Ticket ${ticket.ticketId} resolved` : `Support replied on ${ticket.ticketId}`, body),
    support.emailUser(resolved ? 'resolved' : 'reply', ticket, ticket.user, body)
  ]);
  res.json({ success: true, data: { ticket: await ticketDetail(ticket) } });
}));

router.post('/support/:ticketId/note', catchAsync(async (req, res) => {
  const body = support.clean(req.body.body, 5000);
  if (!body) return res.status(400).json({ success: false, error: 'Write a note.' });
  const ticket = await findTicket(req.params.ticketId);
  if (!ticket) return res.status(404).json({ success: false, error: 'Ticket not found.' });
  ticket.messages.push({ author: 'support', internal: true, body });
  await ticket.save();
  res.json({ success: true, data: { ticket: await ticketDetail(ticket) } });
}));

router.patch('/support/:ticketId', catchAsync(async (req, res) => {
  const ticket = await findTicket(req.params.ticketId);
  if (!ticket) return res.status(404).json({ success: false, error: 'Ticket not found.' });
  const { status, priority } = req.body || {};
  if (priority !== undefined) {
    if (!SupportTicket.PRIORITIES.includes(priority)) return res.status(400).json({ success: false, error: 'Unknown priority.' });
    ticket.priority = priority;
  }
  let becameResolved = false;
  if (status !== undefined && status !== ticket.status) {
    if (!SupportTicket.STATUSES.includes(status)) return res.status(400).json({ success: false, error: 'Unknown status.' });
    const now = new Date();
    becameResolved = status === 'resolved';
    ticket.status = status;
    ticket.resolvedAt = status === 'resolved' ? now : status === 'closed' ? ticket.resolvedAt : undefined;
    ticket.closedAt = status === 'closed' ? now : undefined;
    ticket.messages.push({ author: 'system', body: `Status changed to ${support.STATUS_LABELS[status]}` });
    if (becameResolved) ticket.userUnread = true;
  }
  await ticket.save();
  if (becameResolved) {
    await ticket.populate('user', 'firstName lastName email role avatar createdAt isVerified');
    await Promise.all([
      support.notifyUser(ticket, `Ticket ${ticket.ticketId} resolved`, 'Your support ticket has been resolved. Let us know how we did.'),
      support.emailUser('resolved', ticket, ticket.user)
    ]);
  }
  res.json({ success: true, data: { ticket: await ticketDetail(ticket) } });
}));

// ---------- Verified badges (giveaways and team) ----------

const grantRow = (g, now = new Date()) => ({
  id: g._id, kind: g.kind, months: g.months || null, permanent: !!g.permanent, note: g.note || '',
  startsAt: g.startsAt, endsAt: g.permanent ? null : g.endsAt, status: g.statusAt ? g.statusAt(now) : null,
  grantedBy: g.grantedBy, createdAt: g.createdAt, cancelledAt: g.cancelledAt, cancelledBy: g.cancelledBy,
  user: g.user && g.user._id ? { id: g.user._id, name: fullName(g.user), email: g.user.email, role: g.user.role } : { id: g.user, name: 'Deleted user' }
});

router.get('/badges', catchAsync(async (req, res) => {
  const now = new Date();
  const view = String(req.query.view || 'live');
  const match = {};
  if (view === 'live') Object.assign(match, { cancelledAt: null, endsAt: { $gt: now } });
  else if (view === 'ended') Object.assign(match, { $or: [{ cancelledAt: { $ne: null } }, { endsAt: { $lte: now } }] });
  const [rows, active, scheduled, team, paid] = await Promise.all([
    BadgeGrant.find(match).sort({ createdAt: -1 }).limit(200).populate('user', 'firstName lastName email role'),
    BadgeGrant.countDocuments({ cancelledAt: null, permanent: false, startsAt: { $lte: now }, endsAt: { $gt: now } }),
    BadgeGrant.countDocuments({ cancelledAt: null, startsAt: { $gt: now } }),
    BadgeGrant.countDocuments({ cancelledAt: null, permanent: true }),
    User.countDocuments({ 'verificationSubscription.source': { $ne: 'grant' }, 'verificationSubscription.active': true, 'verificationSubscription.expiresAt': { $gt: now } })
  ]);
  res.json({ success: true, data: { grants: rows.map((g) => grantRow(g, now)), counts: { active, scheduled, team, paid } } });
}));

// Paid badge subscriptions: who is on which plan, auto-renew, when it renews or ends, payment due, revenue.
router.get('/badges/subscribers', catchAsync(async (req, res) => {
  const { PLANS, planOf, isInGrace, badgeEndsAt } = require('../utils/verificationHelper');
  const now = new Date();
  const view = String(req.query.view || 'active');
  const base = { 'verificationSubscription.source': 'paid' };
  const match = view === 'ended'
    ? { ...base, 'verificationSubscription.active': false }
    : view === 'all' ? base : { ...base, 'verificationSubscription.active': true };
  const users = await User.find(match).sort({ 'verificationSubscription.expiresAt': 1 }).limit(500)
    .select('firstName lastName email role verificationSubscription').lean();
  const ids = users.map((u) => u._id);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [paidRows, revenue] = await Promise.all([
    ids.length ? Transaction.aggregate([
      { $match: { user: { $in: ids }, type: 'verification', status: 'completed' } },
      { $group: { _id: '$user', total: { $sum: '$amount' }, payments: { $sum: 1 } } }
    ]) : [],
    Transaction.aggregate([
      { $match: { type: 'verification', status: 'completed' } },
      { $group: {
        _id: null,
        all: { $sum: '$amount' },
        month: { $sum: { $cond: [{ $gte: ['$createdAt', monthStart] }, '$amount', 0] } },
        renewals: { $sum: { $cond: [{ $eq: ['$metadata.autoRenewal', true] }, 1, 0] } }
      } }
    ])
  ]);
  const paidBy = new Map(paidRows.map((r) => [String(r._id), r]));
  const rows = users.map((u) => {
    const sub = u.verificationSubscription || {};
    const plan = planOf(sub.plan);
    const live = sub.active === true && badgeEndsAt(sub) > now;
    const status = !live ? 'ended' : isInGrace(sub, now) ? 'payment_due' : sub.autoRenew ? 'renewing' : 'ending';
    const p = paidBy.get(String(u._id));
    return {
      id: u._id, name: fullName(u), email: u.email, role: u.role,
      plan: plan.id, planLabel: plan.label, price: plan.price,
      autoRenew: sub.autoRenew === true, status,
      since: sub.subscribedAt || null, endsAt: sub.expiresAt || null, lastPaidAt: sub.lastRenewalAt || null,
      totalPaid: round6(p?.total || 0), payments: p?.payments || 0
    };
  });
  const live = rows.filter((r) => r.status !== 'ended');
  const byPlan = Object.fromEntries(Object.keys(PLANS).map((k) => [k, live.filter((r) => r.plan === k).length]));
  res.json({
    success: true,
    data: {
      subscribers: rows,
      counts: {
        active: live.length,
        byPlan,
        autoRenewOn: live.filter((r) => r.autoRenew).length,
        autoRenewOff: live.filter((r) => !r.autoRenew).length,
        paymentDue: live.filter((r) => r.status === 'payment_due').length,
        renewingIn7Days: live.filter((r) => r.status === 'renewing' && new Date(r.endsAt) <= new Date(now.getTime() + 7 * 864e5)).length
      },
      revenue: { allTime: round6(revenue[0]?.all || 0), thisMonth: round6(revenue[0]?.month || 0), renewals: revenue[0]?.renewals || 0 },
      plans: Object.values(PLANS).map((p) => ({ id: p.id, label: p.label, price: p.price, savePercent: p.savePercent }))
    }
  });
}));

// Who an email belongs to, and their badge right now (before granting).
router.get('/badges/lookup', catchAsync(async (req, res) => {
  const email = String(req.query.email || '').trim().toLowerCase();
  if (!email) return res.json({ success: true, data: { user: null } });
  const u = await User.findOne({ email }).select('firstName lastName email role avatar isVerified verificationSubscription').lean();
  if (!u) return res.json({ success: true, data: { user: null } });
  const d = getVerificationDetails(u);
  res.json({
    success: true,
    data: {
      user: {
        id: u._id, name: fullName(u), email: u.email, role: u.role,
        badge: isFounderUser(u) ? 'founder' : d.lifetime ? 'permanent' : d.isVerified ? 'active' : 'none',
        badgeUntil: d.isVerified && !d.lifetime ? d.expiresAt : null,
        badgeSource: u.verificationSubscription?.source || (d.isVerified ? 'paid' : null)
      }
    }
  });
}));

router.post('/badges', catchAsync(async (req, res) => {
  const { email, start, months, permanent, note } = req.body || {};
  try {
    const g = await badges.grant({ email, start, months, permanent, note, by: req.dashboardAdmin.email });
    await g.populate('user', 'firstName lastName email role');
    res.status(201).json({ success: true, data: { grant: grantRow(g) } });
  } catch (err) {
    if (err.statusCode && err.statusCode < 500) return res.status(err.statusCode).json({ success: false, error: err.message });
    throw err;
  }
}));

router.post('/badges/:id/cancel', catchAsync(async (req, res) => {
  if (!oid(req.params.id)) return res.status(404).json({ success: false, error: 'Grant not found.' });
  try {
    const g = await badges.cancel(req.params.id, req.dashboardAdmin.email);
    await g.populate('user', 'firstName lastName email role');
    res.json({ success: true, data: { grant: grantRow(g) } });
  } catch (err) {
    if (err.statusCode && err.statusCode < 500) return res.status(err.statusCode).json({ success: false, error: err.message });
    throw err;
  }
}));

module.exports = router;
