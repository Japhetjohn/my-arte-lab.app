const mongoose = require('mongoose');
const Message = require('../models/Message');
const User = require('../models/User');
const Booking = require('../models/Booking');
const { isUserVerified, isFounder } = require('../utils/verificationHelper');

// Who a message shows as: never the email address.
const PERSON_FIELDS = 'name avatar username firstName lastName role';
const { successResponse, errorResponse } = require('../utils/apiResponse');

/**
 * Send a message to another user
 * POST /api/messages
 */
exports.sendMessage = async (req, res) => {
  try {
    const { recipientId, content, imageUrl, replyTo } = req.body;
    const senderId = req.user.id;

    // Validate input: requires recipientId and at least one of content or imageUrl
    if (!recipientId || (!content?.trim() && !imageUrl?.trim())) {
      return errorResponse(res, 400, 'Recipient ID and message content or image are required');
    }

    if (content && content.trim().length > 2000) {
      return errorResponse(res, 400, 'Message too long. Maximum 2000 characters');
    }

    // Check if recipient exists
    if (!mongoose.Types.ObjectId.isValid(recipientId)) {
      return errorResponse(res, 404, 'Recipient not found');
    }
    const recipient = await User.findById(recipientId).select('name avatar blockedUsers privacy');
    if (!recipient) {
      return errorResponse(res, 404, 'Recipient not found');
    }

    // Prevent messaging yourself
    if (recipientId === senderId) {
      return errorResponse(res, 400, 'You cannot message yourself');
    }

    // Check if sender has blocked recipient
    const senderWithBlocks = await User.findById(senderId).select('blockedUsers name firstName lastName');
    if (senderWithBlocks.blockedUsers.includes(recipientId)) {
      return errorResponse(res, 403, 'You have blocked this user. Unblock them to send messages.');
    }

    // Check if recipient has blocked sender
    if (recipient.blockedUsers.includes(senderId)) {
      return errorResponse(res, 403, 'You cannot message this user.');
    }

    // "Allow messages" off: only people they already talk to or work with can write.
    if (recipient.privacy && recipient.privacy.allowMessages === false) {
      const [talked, worked] = await Promise.all([
        Message.exists({ $or: [{ senderId, recipientId }, { senderId: recipientId, recipientId: senderId }] }),
        Booking.exists({ $or: [{ client: senderId, creator: recipientId }, { client: recipientId, creator: senderId }] })
      ]);
      if (!talked && !worked) {
        return errorResponse(res, 403, "This person isn't taking new messages.");
      }
    }

    // A reply must quote a message from this same conversation.
    let reply = null;
    if (replyTo) {
      if (!mongoose.Types.ObjectId.isValid(replyTo)) return errorResponse(res, 400, "That message can't be replied to.");
      reply = await Message.findOne({
        _id: replyTo,
        $or: [{ senderId, recipientId }, { senderId: recipientId, recipientId: senderId }]
      }).select('senderId content imageUrl').lean();
      if (!reply) return errorResponse(res, 400, "That message can't be replied to.");
    }

    // Create message
    const message = new Message({
      senderId,
      recipientId,
      content: (content || '').trim(),
      imageUrl: imageUrl ? imageUrl.trim() : null,
      ...(reply ? {
        replyTo: reply._id,
        replyPreview: { senderId: reply.senderId, content: (reply.content || '').slice(0, 200), hasImage: !!reply.imageUrl }
      } : {})
    });

    await message.save();

    // No bell notification for messages (they show on the Messages badge), but a push to their devices.
    const senderName = senderWithBlocks.name || [senderWithBlocks.firstName, senderWithBlocks.lastName].filter(Boolean).join(' ') || 'Someone';
    require('../services/pushService').notify(recipientId, {
      title: 'New message',
      body: `${senderName}: ${message.content || 'Sent a photo'}`,
      url: `/messages?user=${senderId}`,
      tag: `dm-${senderId}`
    });

    // Populate sender info for response
    await message.populate('senderId', PERSON_FIELDS);
    await message.populate('recipientId', PERSON_FIELDS);

    return successResponse(res, 201, 'Message sent successfully', { message });

  } catch (error) {
    console.error('Error sending message:', error);
    return errorResponse(res, 500, 'Failed to send message');
  }
};

/**
 * The person a new chat is with (any active user, not only creators)
 * GET /api/messages/contact/:userId
 */
exports.getContact = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return errorResponse(res, 404, 'User not found');
    }
    if (String(userId) === String(req.user.id)) {
      return errorResponse(res, 400, 'You cannot message yourself');
    }
    const user = await User.findOne({ _id: userId, isActive: { $ne: false } })
      .select(`${PERSON_FIELDS} isVerified isFounder verificationSubscription`)
      .lean();
    if (!user) {
      return errorResponse(res, 404, 'User not found');
    }
    return successResponse(res, 200, 'Contact retrieved', {
      user: {
        _id: String(user._id),
        name: user.name,
        firstName: user.firstName,
        lastName: user.lastName,
        avatar: user.avatar,
        username: user.username,
        role: user.role,
        isVerified: isUserVerified(user),
        isFounder: isFounder(user)
      }
    });
  } catch (error) {
    console.error('Error getting contact:', error);
    return errorResponse(res, 500, 'Failed to get contact');
  }
};

/**
 * Get messages between current user and another user
 * GET /api/messages/:userId
 */
exports.getMessages = async (req, res) => {
  try {
    const { userId } = req.params;
    const currentUserId = req.user.id;
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);

    // Get conversation
    const messages = await Message.getConversation(currentUserId, userId, { page, limit });

    // Mark messages as read
    await Message.markAsRead(currentUserId, userId);

    return successResponse(res, 200, 'Messages retrieved', {
      messages,
      pagination: {
        page,
        limit,
        hasMore: messages.length === limit
      }
    });

  } catch (error) {
    console.error('Error getting messages:', error);
    return errorResponse(res, 500, 'Failed to get messages');
  }
};

/**
 * Get all conversations for current user
 * GET /api/messages/conversations
 */
exports.getConversations = async (req, res) => {
  try {
    const userId = req.user.id;
    
    // Add timeout to prevent hanging
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Query timeout')), 10000)
    );
    
    const conversationsPromise = Message.getConversations(userId);
    
    const conversations = await Promise.race([conversationsPromise, timeoutPromise]);

    return successResponse(res, 200, 'Conversations retrieved', {
      conversations: conversations || [],
      count: (conversations || []).length
    });

  } catch (error) {
    console.error('Error getting conversations:', error);
    return successResponse(res, 200, 'Conversations retrieved', {
      conversations: [],
      count: 0
    });
  }
};

/**
 * Mark messages from a user as read
 * PATCH /api/messages/:userId/read
 */
exports.markAsRead = async (req, res) => {
  try {
    const { userId } = req.params;
    const currentUserId = req.user.id;

    const count = await Message.markAsRead(currentUserId, userId);

    return successResponse(res, 200, 'Messages marked as read', { count });

  } catch (error) {
    console.error('Error marking messages as read:', error);
    return errorResponse(res, 500, 'Failed to mark messages as read');
  }
};

/**
 * Get unread message count
 * GET /api/messages/unread-count
 */
exports.getUnreadCount = async (req, res) => {
  try {
    const userId = req.user.id;

    const count = await Message.getUnreadCount(userId);

    return successResponse(res, 200, 'Unread count retrieved', { count });

  } catch (error) {
    console.error('Error getting unread count:', error);
    return errorResponse(res, 500, 'Failed to get unread count');
  }
};

/**
 * Delete a message (only sender can delete their own message)
 * DELETE /api/messages/:messageId
 */
exports.deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const userId = req.user.id;

    const message = await Message.findById(messageId);

    if (!message) {
      return errorResponse(res, 404, 'Message not found');
    }

    // Only sender can delete
    if (message.senderId.toString() !== userId) {
      return errorResponse(res, 403, 'You can only delete your own messages');
    }

    await Message.findByIdAndDelete(messageId);

    return successResponse(res, 200, 'Message deleted successfully');

  } catch (error) {
    console.error('Error deleting message:', error);
    return errorResponse(res, 500, 'Failed to delete message');
  }
};

/**
 * Toggle reaction on a message
 * POST /api/messages/:messageId/reactions
 */
exports.toggleReaction = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;
    const userId = req.user.id;

    if (!emoji || typeof emoji !== 'string' || emoji.trim().length === 0 || emoji.length > 10) {
      return errorResponse(res, 400, 'Valid emoji is required');
    }

    const message = await Message.findById(messageId);
    if (!message) {
      return errorResponse(res, 404, 'Message not found');
    }

    // Permission check: only conversation participants can react
    if (message.senderId.toString() !== userId && message.recipientId.toString() !== userId) {
      return errorResponse(res, 403, 'You are not authorized to react to this message');
    }

    if (!Array.isArray(message.reactions)) {
      message.reactions = [];
    }

    const cleanEmoji = emoji.trim();
    const existingIndex = message.reactions.findIndex(
      r => r.userId.toString() === userId
    );

    if (existingIndex > -1) {
      if (message.reactions[existingIndex].emoji === cleanEmoji) {
        // Toggle off if clicking the exact same emoji
        message.reactions.splice(existingIndex, 1);
      } else {
        // Update reaction to new emoji
        message.reactions[existingIndex].emoji = cleanEmoji;
        message.reactions[existingIndex].createdAt = new Date();
      }
    } else {
      // Add new reaction
      message.reactions.push({
        userId,
        emoji: cleanEmoji,
        createdAt: new Date()
      });
    }

    await message.save();

    return successResponse(res, 200, 'Reaction updated successfully', {
      messageId: message._id,
      reactions: message.reactions
    });

  } catch (error) {
    console.error('Error toggling reaction:', error);
    return errorResponse(res, 500, 'Failed to update reaction');
  }
};
