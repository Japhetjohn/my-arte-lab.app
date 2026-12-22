const express = require('express');
const router = express.Router();
const {
  getFeed,
  getServiceById,
  getMyServices,
  addService,
  updateService,
  deleteService,
  uploadServiceImage,
  deleteServiceImage,
  toggleLike,
  toggleRepost,
  getComments,
  addComment,
  toggleCommentLike,
  recordImpression
} = require('../controllers/servicesController');
const { protect, optionalAuth } = require('../middleware/auth');
const { clearFeedCache } = require('../controllers/servicesController');
const { upload } = require('../services/uploadService');

// Public endpoints (with optionalAuth to identify current user likes and impressions)
// Any change to a post, like or comment clears this server's short feed cache once it is saved.
router.use((req, res, next) => {
  if (req.method !== 'GET' && !req.path.endsWith('/impression')) {
    res.on('finish', () => { if (res.statusCode < 400) clearFeedCache(); });
  }
  next();
});

router.get('/feed', optionalAuth, getFeed);
router.get('/:serviceId', optionalAuth, getServiceById);
router.get('/:serviceId/comments', optionalAuth, getComments);
router.post('/:serviceId/impression', optionalAuth, recordImpression);

// Authenticated social engagement endpoints
router.post('/:serviceId/like', protect, toggleLike);
router.post('/:serviceId/repost', protect, toggleRepost);
router.post('/:serviceId/comments', protect, addComment);
router.post('/:serviceId/comments/:commentId/like', protect, toggleCommentLike);

// Creator service management
router.get('/', protect, getMyServices);
router.post('/', protect, addService);
router.put('/:serviceId', protect, updateService);
router.delete('/:serviceId', protect, deleteService);

router.post('/:serviceId/images', protect, upload.single('image'), uploadServiceImage);
router.delete('/:serviceId/images/:imageIndex', protect, deleteServiceImage);

module.exports = router;
