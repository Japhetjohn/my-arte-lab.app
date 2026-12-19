const BOOKING_LIMITS = {
  MIN_AMOUNT: 1,
  MAX_AMOUNT: 1000000,
  MAX_PER_USER_PER_HOUR: 10,
  ESCROW_HOLD_DAYS: 30
};

const PLATFORM_CONFIG = {
  COMMISSION_RATE: parseFloat(process.env.PLATFORM_COMMISSION) || 20,
  COMMISSION_RATE: parseFloat(process.env.PLATFORM_COMMISSION) || 10,
  MINIMUM_WITHDRAWAL: parseFloat(process.env.MINIMUM_WITHDRAWAL) || 0.01,
  SUPPORTED_CURRENCIES: ['USDC', 'DAI'],
  DEFAULT_CURRENCY: 'USDC',
  DEFAULT_NETWORK: 'Solana',
  PLATFORM_WALLET_ADDRESS: process.env.PLATFORM_WALLET_ADDRESS || '5JV7n8AyDDdgrxhk5Q1wrEdfounkxYchEMSKStLfo48h',
  USE_TEMP_WALLETS: false // Send platform fees directly to main platform wallet
};

const RATE_LIMITS = {
  AUTH: {
    // Increased for high-traffic scenarios (500 concurrent registrations)
    // 20 attempts per 15 minutes allows for legitimate spikes while preventing brute force
    WINDOW_MS: 15 * 60 * 1000,
    MAX_REQUESTS: 20,
    SKIP_SUCCESSFUL: true
  },
  API: {
    // 2000 requests per 15 minutes for high traffic
    WINDOW_MS: 15 * 60 * 1000,
    MAX_REQUESTS: 2000
  },
  WEBHOOK: {
    // Webhooks can handle more traffic
    WINDOW_MS: 1 * 60 * 1000,
    MAX_REQUESTS: 500
  },
  PASSWORD_RESET: {
    WINDOW_MS: 60 * 60 * 1000,
    MAX_REQUESTS: 5 // Slightly increased but still restrictive
  }
};

const SECURITY = {
  MAX_LOGIN_ATTEMPTS: parseInt(process.env.MAX_LOGIN_ATTEMPTS) || 5,
  LOCKOUT_DURATION_MINUTES: parseInt(process.env.LOCKOUT_DURATION) || 10,
  BCRYPT_ROUNDS: parseInt(process.env.BCRYPT_ROUNDS) || 12,
  JWT_EXPIRE: process.env.JWT_EXPIRE || '7d',
  JWT_REFRESH_EXPIRE: process.env.JWT_REFRESH_EXPIRE || '30d',
  PASSWORD_REGEX: /^(?=.*[a-z])(?=.*[A-Z]).{8,}$/,
  PASSWORD_MIN_LENGTH: 8
};

const VERIFICATION = {
  EMAIL_CODE_LENGTH: 6,
  EMAIL_CODE_EXPIRE_MINUTES: 30,
  PASSWORD_RESET_EXPIRE_MINUTES: 30
};

const USER_ROLES = {
  CLIENT: 'client',
  CREATOR: 'creator',
  ADMIN: 'admin'
};

const CREATOR_CATEGORIES = {
  PHOTOGRAPHY: 'photography',
  VIDEOGRAPHY: 'videography',
  GRAPHIC_DESIGN: 'graphic_design',
  UI_UX_DESIGN: 'ui_ux_design',
  CONTENT_CREATION: 'content_creation',
  UGC_CREATORS: 'ugc_creators',
  CREATIVE_DIRECTION: 'creative_direction',
  MOTION_GRAPHICS: 'motion_graphics',
  CRAFTS_HANDMADE: 'crafts_handmade',
  OTHER: 'other'
};

// The names the apps show for each category. Older app versions sent these instead of the id.
const CATEGORY_NAME_TO_ID = {
  'photography': 'photography',
  'videography & video editing': 'videography',
  'videography': 'videography',
  'graphic design': 'graphic_design',
  'ui/ux design': 'ui_ux_design',
  'content creation': 'content_creation',
  'ugc creators': 'ugc_creators',
  'creative direction': 'creative_direction',
  'motion graphics & animation': 'motion_graphics',
  'motion graphics': 'motion_graphics',
  'crafts & handmade arts': 'crafts_handmade',
  'others': 'other',
  'other': 'other'
};

/** Turns a category id or its shown name into the id; unknown values are returned unchanged. */
const normalizeCategory = (value) => {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  if (Object.values(CREATOR_CATEGORIES).includes(key)) return key;
  return CATEGORY_NAME_TO_ID[key] || value;
};

const BOOKING_STATUS = {
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled'
};

const PAYMENT_STATUS = {
  PENDING: 'pending',
  PAID: 'paid',
  RELEASED: 'released',
  REFUNDED: 'refunded'
};

const TRANSACTION_TYPES = {
  DEPOSIT: 'deposit',
  WITHDRAWAL: 'withdrawal',
  PAYMENT: 'payment',
  EARNING: 'earning',
  ESCROW: 'escrow',
  REFUND: 'refund',
  PLATFORM_FEE: 'platform_fee',
  SWAP: 'swap'
};

const WALLET_ENCRYPTION = {
  VERSION: '1',
  ALGORITHM: 'aes-256-cbc',
  IV_LENGTH: 16,
  KEY_LENGTH: 32
};

const WEBHOOK_REPLAY_PROTECTION = {
  TTL_DAYS: 30,
  MAX_AGE_MINUTES: 5
};

const DEFAULT_LOCATION = {
  COUNTRY: 'Nigeria',
  FORMAT_SEPARATOR: ', '
};

const ADMIN_CONFIG = {
  NOTIFICATION_EMAIL: process.env.ADMIN_EMAIL || 'japhetjohnk@gmail.com',
  NOTIFICATION_EMAILS: (process.env.ADMIN_EMAILS || process.env.ADMIN_EMAIL || 'japhetjohnk@gmail.com')
    .split(',')
    .map(e => e.trim())
    .filter(Boolean)
};

module.exports = {
  BOOKING_LIMITS,
  PLATFORM_CONFIG,
  RATE_LIMITS,
  SECURITY,
  VERIFICATION,
  USER_ROLES,
  CREATOR_CATEGORIES,
  normalizeCategory,
  BOOKING_STATUS,
  PAYMENT_STATUS,
  TRANSACTION_TYPES,
  WALLET_ENCRYPTION,
  WEBHOOK_REPLAY_PROTECTION,
  DEFAULT_LOCATION,
  ADMIN_CONFIG
};
