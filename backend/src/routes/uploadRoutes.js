const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { upload } = require('../services/uploadService');
const { successResponse } = require('../utils/apiResponse');
const { catchAsync, ErrorHandler } = require('../utils/errorHandler');
const { uploadPortfolio } = require('../services/uploadService');
const {
  uploadAvatar,
  uploadCover,
  uploadPortfolio: uploadPortfolioController,
  deletePortfolioImage,
  uploadBookingAttachment
} = require('../controllers/uploadController');

const { perUserLimiter } = require('../config/rateLimiting');
const { uploadVideo, processVideo } = require('../services/videoService');
const { getBaseUrl } = require('../services/uploadService');

router.use(protect);

// Uploads are heavy: cap them per person.
const imageLimiter = perUserLimiter('upload-image', 15 * 60 * 1000, 120, 'Too many uploads. Please wait a few minutes.');
const videoLimiter = perUserLimiter('upload-video', 60 * 60 * 1000, 20, 'Too many videos this hour. Please try again later.');
router.use(['/image', '/avatar', '/cover', '/portfolio', '/booking-attachment'], imageLimiter);

// Post video: converted to a small MP4 that plays everywhere, plus a cover frame.
router.post('/video', videoLimiter, uploadVideo.single('video'), catchAsync(async (req, res, next) => {
  if (!req.file) {
    return next(new ErrorHandler('Please choose a video', 400));
  }
  const result = await processVideo(req.file.path);
  const base = getBaseUrl(req);
  successResponse(res, 200, 'Video uploaded', {
    url: `${base}/uploads/videos/${result.fileName}`,
    poster: `${base}/uploads/videos/${result.posterName}`,
    width: result.width,
    height: result.height,
    duration: result.duration
  });
}));

// Generic image upload - returns URL only
router.post('/image', upload.single('image'), catchAsync(async (req, res, next) => {
  if (!req.file) {
    return next(new ErrorHandler('Please upload an image', 400));
  }

  // Use portfolio upload function (generic image upload)
  const result = await uploadPortfolio(req.file.buffer, req.file.originalname, req);

  successResponse(res, 200, 'Image uploaded successfully', {
    url: result.secure_url,
    publicId: result.public_id
  });
}));

router.post('/avatar', upload.single('avatar'), uploadAvatar);

router.post('/cover', upload.single('cover'), uploadCover);

router.post('/portfolio', upload.single('portfolio'), uploadPortfolioController);

router.delete('/portfolio/:index', deletePortfolioImage);

router.post('/booking-attachment', upload.single('file'), uploadBookingAttachment);

module.exports = router;
