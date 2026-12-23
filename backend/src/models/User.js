const mongoose = require('mongoose');
// Native bcrypt hashes on background threads (the server keeps answering other requests while a password
// is checked). Same hash format as bcryptjs, so existing passwords keep working; bcryptjs is the fallback.
let bcrypt;
try {
  bcrypt = require('bcrypt');
} catch {
  bcrypt = require('bcryptjs');
}
const { SECURITY, USER_ROLES, CREATOR_CATEGORIES, normalizeCategory } = require('../utils/constants');
const { formatLocation } = require('../utils/formatters');

const userSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: [true, 'Please provide your first name'],
    trim: true,
    maxlength: [50, 'First name cannot exceed 50 characters']
  },

  lastName: {
    type: String,
    required: [true, 'Please provide your last name'],
    trim: true,
    maxlength: [50, 'Last name cannot exceed 50 characters']
  },

  email: {
    type: String,
    required: [true, 'Please provide your email'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email']
  },

  password: {
    type: String,
    required: false,
    validate: {
      validator: function (value) {
        if (!value || value === 'OAUTH_USER_NO_PASSWORD') {
          return true;
        }
        if (value.length < SECURITY.PASSWORD_MIN_LENGTH) {
          return false;
        }
        return SECURITY.PASSWORD_REGEX.test(value);
      },
      message: 'Password must be at least 8 characters and contain at least one uppercase and one lowercase letter'
    },
    select: false
  },

  googleId: {
    type: String,
    unique: true,
    sparse: true
  },

  authProvider: {
    type: String,
    enum: ['local', 'google'],
    default: 'local'
  },

  role: {
    type: String,
    enum: Object.values(USER_ROLES),
    default: USER_ROLES.CLIENT
  },

  bio: {
    type: String,
    maxlength: [500, 'Bio cannot exceed 500 characters']
  },

  avatar: {
    type: String,
    default: null
  },

  coverImage: {
    type: String,
    default: null
  },

  location: {
    // Geospatial coordinates [longitude, latitude]
    type: {
      type: String,
      enum: ['Point'],
      default: null
    },
    coordinates: {
      type: [Number],
      default: null
    },
    localArea: {
      type: String,
      trim: true,
      default: null
    },
    state: {
      type: String,
      trim: true,
      default: null
    },
    country: {
      type: String,
      trim: true,
      default: null
    }
  },

  countryCode: {
    type: String,
    trim: true,
    uppercase: true,
    maxlength: 2,
    default: null
  },

  phoneNumber: {
    type: String,
    trim: true,
    default: null
  },

  phoneNumberVisible: {
    type: Boolean,
    default: false
  },

  category: {
    type: [String],
    validate: {
      validator: function (categories) {
        if (this.role !== USER_ROLES.CREATOR) return true;
        // Handle both array and legacy string values
        const cats = Array.isArray(categories) ? categories : categories ? [categories] : [];
        if (cats.length === 0) return false;
        if (cats.length > 3) return false;
        const validCategories = [...Object.values(CREATOR_CATEGORIES), ''];
        return cats.every(cat => validCategories.includes(cat));
      },
      message: 'Creators must select 1 to 3 valid categories'
    },
    required: function () { return this.role === USER_ROLES.CREATOR; },
    set: function (val) {
      // Normalize to array: convert legacy string values to array
      if (!val) return val;
      return (Array.isArray(val) ? val : [val]).map(normalizeCategory);
    }
  },

  skills: [{
    type: String
  }],

  portfolio: [{
    title: String,
    image: String,
    description: String,
    createdAt: { type: Date, default: Date.now }
  }],

  services: [{
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: [100, 'Service title cannot exceed 100 characters']
    },
    description: {
      type: String,
      required: true,
      trim: true
    },
    // Photos and videos (.mp4) in display order.
    images: {
      type: [String],
      validate: {
        validator: (v) => !v || v.length <= 10,
        message: 'A post can have up to 10 photos and videos'
      }
    },
    directLink: {
      type: String,
      trim: true,
      match: [/^https?:\/\/.+/, 'Please provide a valid URL']
    },
    // A quote: the post this one quotes (shown embedded under the text).
    quoteOf: {
      type: mongoose.Schema.Types.ObjectId,
      default: undefined
    },
    packages: [{
      name: {
        type: String,
        required: true,
        enum: ['Basic', 'Standard', 'Premium']
      },
      description: String,
      suggestedPrice: {
        type: Number,
        min: 0
      },
      deliveryDays: {
        type: Number,
        min: 1
      },
      revisions: {
        type: String,
        default: '2'
      },
      features: [String],
      popular: {
        type: Boolean,
        default: false
      }
    }],
    likes: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }],
    comments: [{
      user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      },
      userName: String,
      userAvatar: String,
      // A reply points at the top-level comment it sits under (one level of replies).
      parentId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null
      },
      text: {
        type: String,
        required: true,
        trim: true,
        maxlength: 1000
      },
      likes: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      }],
      likesCount: {
        type: Number,
        default: 0
      },
      createdAt: {
        type: Date,
        default: Date.now
      }
    }],
    impressions: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }],
    impressionsCount: {
      type: Number,
      default: 0
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],

  rating: {
    average: { type: Number, default: 0, min: 0, max: 5 },
    count: { type: Number, default: 0 }
  },

  // Pricing range for services
  priceRange: {
    min: { type: Number, default: 0, min: 0 },
    max: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'USD' }
  },

  // Legacy field for backward compatibility
  startingPrice: {
    type: Number,
    default: 0,
    min: 0
  },

  wallet: {
    balance: {
      type: Number,
      default: 0
    },
    pendingBalance: {
      type: Number,
      default: 0
    },
    pendingWithdrawal: {
      type: Number,
      default: 0,
      min: 0
    },
    lastUpdated: {
      type: Date,
      default: Date.now
    }
  },

  // Balance tracking
  balance: {
    type: Number,
    default: 0,
    min: 0
  },
  pendingBalance: {
    type: Number,
    default: 0,
    min: 0
  },
  pendingWithdrawal: {
    type: Number,
    default: 0,
    min: 0
  },
  totalEarnings: {
    type: Number,
    default: 0,
    min: 0
  },
  currency: {
    type: String,
    enum: ['USDC', 'DAI', 'NGN', 'USD'],
    default: 'USDC'
  },
  network: {
    type: String,
    default: null
  },
  lastUpdated: {
    type: Date,
    default: Date.now
  },

  // Beneficiaries for withdrawals
  beneficiaries: [{
    id: {
      type: String,
      default: function () { return require('uuid').v4(); }
    },
    type: {
      type: String,
      enum: ['bank_account', 'mobile_money'],
      required: true
    },
    accountNumber: String,
    accountName: String,
    bankCode: String,
    bankName: String,
    phoneNumber: String,
    provider: {
      type: String,
      enum: ['MTN', 'AIRTEL', 'GLO', '9MOBILE', '']
    },
    isDefault: {
      type: Boolean,
      default: false
    },
    addedAt: {
      type: Date,
      default: Date.now
    }
  }],

  isEmailVerified: {
    type: Boolean,
    default: false
  },

  isOnboarded: {
    type: Boolean
  },

  isPhoneVerified: {
    type: Boolean,
    default: false
  },

  isIdVerified: {
    type: Boolean,
    default: false
  },

  isActive: {
    type: Boolean,
    default: true
  },

  isVerified: {
    type: Boolean,
    default: false
  },

  isFounder: {
    type: Boolean,
    default: false
  },

  verificationSubscription: {
    active: { type: Boolean, default: false },
    // 'paid' (bought in the app) or 'grant' (given from the dashboard: giveaway or team).
    source: { type: String, enum: ['paid', 'grant'] },
    subscribedAt: { type: Date },
    expiresAt: { type: Date },
    lastRenewalAt: { type: Date },
    autoRenew: { type: Boolean, default: true },
    // Which plan renews: 1 month (1 USDC), 6 months (5 USDC) or 1 year (10 USDC).
    plan: { type: String, enum: ['monthly', 'half_year', 'yearly'], default: 'monthly' },
    // Day of the month the badge renews on (the day they subscribed), so it never drifts.
    renewDay: { type: Number, min: 1, max: 31 },
    // Payment-failed emails already sent for this due date: the first on the due date, a reminder the last day.
    renewalNoticeFor: { type: Date },
    renewalReminderFor: { type: Date }
  },

  // Creator availability status
  availability: {
    type: String,
    enum: ['available', 'busy', 'unavailable'],
    default: 'available'
  },

  emailVerificationToken: String,
  emailVerificationExpire: Date,
  resetPasswordToken: String,
  resetPasswordExpire: Date,
  loginAttempts: { type: Number, default: 0 },
  lockUntil: Date,

  // Two-Factor Authentication
  twoFactorSecret: {
    type: String,
    select: false // Don't include in queries by default for security
  },
  twoFactorEnabled: {
    type: Boolean,
    default: false
  },
  twoFactorBackupCodes: [{
    code: {
      type: String,
      required: true
    },
    used: {
      type: Boolean,
      default: false
    },
    usedAt: Date
  }],

  profileVisibility: {
    type: String,
    enum: ['public', 'private', 'clients'],
    default: 'public'
  },

  privacy: {
    publicProfile: {
      type: Boolean,
      default: true
    },
    showActivity: {
      type: Boolean,
      default: true
    },
    allowMessages: {
      type: Boolean,
      default: true
    }
  },

  lastLogin: Date,
  lastActive: Date,

  completedBookings: {
    type: Number,
    default: 0
  },

  responseTime: {
    type: Number,
    default: null
  },

  metrics: {
    responseRate: {
      type: Number,
      default: 100,
      min: 0,
      max: 100
    },
    onTimeDeliveryRate: {
      type: Number,
      default: 100,
      min: 0,
      max: 100
    },
    repeatClientRate: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    totalEarnings: {
      type: Number,
      default: 0
    },
    averageOrderValue: {
      type: Number,
      default: 0
    }
  },

  badges: [{
    type: {
      type: String,
      enum: ['top_rated', 'power_seller', 'rising_talent', 'fast_responder', 'reliable', 'new_seller']
    },
    earnedAt: {
      type: Date,
      default: Date.now
    }
  }],

  profileCompletion: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },

  favoriteCreators: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],

  seoSlug: {
    type: String
  },

  blockedUsers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }]

}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

userSchema.index({ role: 1 });
userSchema.index({ category: 1 });
userSchema.index({ 'rating.average': -1 });
userSchema.index({ email: 1, googleId: 1 });
userSchema.index({ role: 1, category: 1, 'rating.average': -1 });
userSchema.index({ seoSlug: 1 }, { unique: true, sparse: true });

// Geospatial index for location-based queries
userSchema.index({ 'location.coordinates': '2dsphere' });

userSchema.virtual('name').get(function () {
  return `${this.firstName} ${this.lastName}`;
});

userSchema.virtual('formattedLocation').get(function () {
  return formatLocation(this.location);
});

// Helper: convert a display name into a URL-safe slug
function slugify(text) {
  return text
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-');
}

// Helper: ensure a slug is unique among users
async function generateUniqueSlug(name, UserModel, excludeId) {
  let baseSlug = slugify(name);
  if (!baseSlug) baseSlug = 'creator';

  let slug = baseSlug;
  let counter = 2;

  while (true) {
    const query = { seoSlug: slug };
    if (excludeId) query._id = { $ne: excludeId };
    // eslint-disable-next-line no-await-in-loop
    const existing = await UserModel.findOne(query).select('_id').lean();
    if (!existing) return slug;
    slug = `${baseSlug}-${counter}`;
    counter += 1;
  }
}

userSchema.methods.generateSlug = async function () {
  const name = `${this.firstName || ''} ${this.lastName || ''}`.trim();
  if (!name) return;
  this.seoSlug = await generateUniqueSlug(name, this.constructor, this._id);
};

userSchema.pre('save', async function (next) {
  try {
    if (this.isModified('password')) {
      let rounds = SECURITY.BCRYPT_ROUNDS;
      if (isNaN(rounds) || rounds < 10) {
        rounds = 12;
      }
      const salt = await bcrypt.genSalt(rounds);
      this.password = await bcrypt.hash(this.password, salt);
    }

    // Auto-generate a slug for creators when missing or when the name changes
    if (
      this.role === 'creator' &&
      (!this.seoSlug || this.isModified('firstName') || this.isModified('lastName'))
    ) {
      await this.generateSlug();
    }

    // Normalize and synchronize countryCode and location.country
    try {
      const { normalizeCountryCode, getCountryName } = require('../utils/countryUtils');
      if (this.countryCode) {
        const norm = normalizeCountryCode(this.countryCode);
        if (norm) {
          this.countryCode = norm;
          if (!this.location) this.location = {};
          if (!this.location.country) {
            this.location.country = getCountryName(norm);
          }
        }
      } else if (this.location && this.location.country) {
        const norm = normalizeCountryCode(this.location.country);
        if (norm) {
          this.countryCode = norm;
        }
      }
    } catch (cErr) {
      // Safe fallback
    }

    next();
  } catch (error) {
    next(error);
  }
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  try {
    if (!candidatePassword || candidatePassword === 'OAUTH_USER_NO_PASSWORD' || !this.password) {
      return false;
    }
    return await bcrypt.compare(candidatePassword, this.password);
  } catch (error) {
    throw new Error('Password comparison failed');
  }
};

userSchema.methods.isLocked = function () {
  return !!(this.lockUntil && this.lockUntil > Date.now());
};

userSchema.methods.incLoginAttempts = async function () {
  if (this.lockUntil && this.lockUntil < Date.now()) {
    return await this.updateOne({
      $set: { loginAttempts: 1 },
      $unset: { lockUntil: 1 }
    });
  }

  const updates = { $inc: { loginAttempts: 1 } };

  if (this.loginAttempts + 1 >= SECURITY.MAX_LOGIN_ATTEMPTS && !this.isLocked()) {
    updates.$set = { lockUntil: Date.now() + (SECURITY.LOCKOUT_DURATION_MINUTES * 60 * 1000) };
  }

  return await this.updateOne(updates);
};

userSchema.methods.resetLoginAttempts = async function () {
  return await this.updateOne({
    $set: { loginAttempts: 0 },
    $unset: { lockUntil: 1 }
  });
};

userSchema.methods.updateWalletBalance = async function (amount, type = 'add') {
  const amountChange = type === 'add' ? amount : -amount;

  const result = await this.constructor.findOneAndUpdate(
    { _id: this._id, __v: this.__v },
    {
      $inc: {
        'wallet.balance': amountChange,
        'balance': amountChange,
        'wallet.pendingBalance': amountChange,
        'pendingBalance': amountChange,
        __v: 1
      },
      $set: {
        'wallet.lastUpdated': Date.now(),
        'lastUpdated': Date.now()
      }
    },
    { new: true }
  );

  if (!result) {
    const { ErrorHandler } = require('../utils/errorHandler');
    throw new ErrorHandler('Concurrent modification detected during wallet update', 409);
  }

  Object.assign(this, result.toObject());
  return result;
};

userSchema.methods.getPublicProfile = function () {
  const obj = this.toObject();
  // Wallet key material is never sent to any client, including the account owner.
  require('../utils/publicCreator').stripWalletSecrets(obj);

  // Add virtual fields
  obj.id = obj._id.toString();
  obj.name = this.name;

  // Compute isVerified on-the-fly using the authoritative verification rule
  const { isUserVerified, isFounder, isPermanentExpiry } = require('../utils/verificationHelper');
  obj.isVerified = isUserVerified(this);
  obj.isFounder = isFounder(this);
  if (obj.verificationSubscription) {
    delete obj.verificationSubscription.renewalNoticeFor;
    delete obj.verificationSubscription.renewalReminderFor;
  }
  if (obj.isVerified && isPermanentExpiry(obj.verificationSubscription?.expiresAt)) {
    // Team badge: no end date to show.
    obj.verificationSubscription = { ...obj.verificationSubscription, expiresAt: undefined, lifetime: true };
  }
  if (obj.isFounder) {
    obj.verificationSubscription = {
      ...(obj.verificationSubscription || {}),
      active: true,
      lifetime: true
    };
  }

  // Onboarding status determination:
  // An account is considered onboarded if:
  // 1. Explicitly true (completed onboarding)
  // 2. Or established / legacy user:
  //    - Account existed before the onboarding feature rollout (Oct 23, 2026)
  //    - Registered with email/password (password hash is present and not 'OAUTH_USER_NO_PASSWORD')
  //    - Has established creator data (bio, services, portfolio, or category)
  // Only genuinely new OAuth users created without a custom password on or after Oct 23, 2026 require onboarding.
  const isNewOAuthUser =
    Boolean(this.googleId || this.authProvider === 'google') &&
    this.createdAt &&
    new Date(this.createdAt) >= new Date('2026-10-23T15:00:00.000Z');

  const isEstablishedUser =
    (this.createdAt && new Date(this.createdAt) < new Date('2026-10-23T15:00:00.000Z')) ||
    (!this.googleId && this.authProvider !== 'google') ||
    (this.role === 'creator' && (this.bio || (this.services && this.services.length > 0) || (this.category && this.category.length > 0)));

  if (this.isOnboarded === true) {
    obj.isOnboarded = true;
  } else if (!isNewOAuthUser && isEstablishedUser) {
    obj.isOnboarded = true;
  } else {
    // Brand new OAuth registration that has not completed onboarding
    obj.isOnboarded = false;
  }

  // Remove sensitive fields
  delete obj.password;
  delete obj.emailVerificationToken;
  delete obj.emailVerificationExpire;
  delete obj.resetPasswordToken;
  delete obj.resetPasswordExpire;
  delete obj.loginAttempts;
  delete obj.lockUntil;

  return obj;
};

module.exports = mongoose.model('User', userSchema);
