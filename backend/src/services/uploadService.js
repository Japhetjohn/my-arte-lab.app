const multer = require('multer');
const path = require('path');
const fs = require('fs').promises;
const crypto = require('crypto');
const sharp = require('sharp');

// Define upload directories
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
const AVATARS_DIR = path.join(UPLOAD_DIR, 'avatars');
const COVERS_DIR = path.join(UPLOAD_DIR, 'covers');
const PORTFOLIO_DIR = path.join(UPLOAD_DIR, 'portfolio');
const SERVICES_DIR = path.join(UPLOAD_DIR, 'services');

// Ensure directories exist
const ensureDirectories = async () => {
  const dirs = [UPLOAD_DIR, AVATARS_DIR, COVERS_DIR, PORTFOLIO_DIR, SERVICES_DIR];
  for (const dir of dirs) {
    try {
      await fs.mkdir(dir, { recursive: true });
    } catch (error) {
      console.error(`Error creating directory ${dir}:`, error);
    }
  }
};

ensureDirectories();

// Multer configuration with memory storage for processing
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 20 * 1024 * 1024, // 20MB
    files: 1
  },
  fileFilter: (req, file, cb) => {
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(String(file.mimetype).toLowerCase())) {
      return cb(new Error('Only image files are allowed'), false);
    }
    cb(null, true);
  }
});

// Generate unique filename
const generateFileName = (originalName) => {
  const ext = '.jpg'; // Always convert to jpg
  const randomName = crypto.randomBytes(16).toString('hex');
  return `${Date.now()}-${randomName}${ext}`;
};

// Get base URL for images
// In production, derive from request headers if API_URL is not set
const getBaseUrl = (req = null) => {
  if (process.env.API_URL) {
    return process.env.API_URL;
  }
  if (req) {
    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:5000';
    return `${protocol}://${host}`;
  }
  return 'http://localhost:5000';
};

// Sharp fit modes mapping
const getSharpFit = (fit) => {
  switch (fit) {
    case 'cover':
      return 'cover';
    case 'contain':
      return 'contain';
    case 'inside':
    default:
      return 'inside';
  }
};

// Upload and process image using Sharp
const uploadImage = async (fileBuffer, options = {}) => {
  const {
    folder = 'portfolio',
    width = 1200,
    height = 1200,
    fit = 'inside',
    quality = 85,
    originalName = 'image.jpg'
  } = options;

  // Determine directory
  let uploadDir;
  switch (folder) {
    case 'avatars':
      uploadDir = AVATARS_DIR;
      break;
    case 'covers':
      uploadDir = COVERS_DIR;
      break;
    case 'services':
      uploadDir = SERVICES_DIR;
      break;
    default:
      uploadDir = PORTFOLIO_DIR;
  }

  // Generate unique filename
  const fileName = generateFileName(originalName);
  const filePath = path.join(uploadDir, fileName);

  // Process and save image with Sharp
  const sharpFit = getSharpFit(fit);
  
  // rotate() applies the phone's orientation; metadata (GPS, camera) is not copied to the output.
  // Small photos are never blown up; covers/avatars still fill their frame.
  await sharp(fileBuffer, { limitInputPixels: 100_000_000 })
    .rotate()
    .resize(width, height, {
      fit: sharpFit,
      withoutEnlargement: sharpFit === 'inside'
    })
    .jpeg({ quality, progressive: true, mozjpeg: true })
    .toFile(filePath);

  // Return result in Cloudinary-compatible format
  const baseUrl = getBaseUrl(options.req);
  const publicPath = `/uploads/${folder}/${fileName}`;
  const secure_url = `${baseUrl}${publicPath}`;

  return {
    secure_url,
    public_id: `${folder}/${fileName}`,
    url: secure_url,
    folder,
    fileName
  };
};

const uploadAvatar = async (fileBuffer, originalName = 'avatar.jpg', req = null) => {
  return uploadImage(fileBuffer, {
    folder: 'avatars',
    width: 400,
    height: 400,
    fit: 'cover',
    quality: 90,
    originalName,
    req
  });
};

const uploadCover = async (fileBuffer, originalName = 'cover.jpg', req = null) => {
  return uploadImage(fileBuffer, {
    folder: 'covers',
    width: 1200,
    height: 400,
    fit: 'cover',
    quality: 85,
    originalName,
    req
  });
};

const uploadPortfolio = async (fileBuffer, originalName = 'portfolio.jpg', req = null) => {
  return uploadImage(fileBuffer, {
    folder: 'portfolio',
    width: 1600,
    height: 1600,
    fit: 'inside',
    quality: 82,
    originalName,
    req
  });
};

const uploadServiceImage = async (fileBuffer, originalName = 'service.jpg', req = null) => {
  return uploadImage(fileBuffer, {
    folder: 'services',
    width: 800,
    height: 600,
    fit: 'inside',
    quality: 85,
    originalName,
    req
  });
};

const deleteImage = async (publicId) => {
  try {
    // publicId format: "folder/filename"
    const filePath = path.join(UPLOAD_DIR, publicId);
    await fs.unlink(filePath);
    return { result: 'ok' };
  } catch (error) {
    console.error('Image delete error:', error);
    throw error;
  }
};

module.exports = {
  getBaseUrl,
  upload,
  uploadImage,
  uploadAvatar,
  uploadCover,
  uploadPortfolio,
  uploadServiceImage,
  deleteImage
};
