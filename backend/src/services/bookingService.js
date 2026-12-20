const mongoose = require('mongoose');
const settlementService = require('./settlementService');
const Booking = require('../models/Booking');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Notification = require('../models/Notification');
const notificationService = require('./notificationService');
const { ErrorHandler } = require('../utils/errorHandler');
const { BOOKING_LIMITS, PLATFORM_CONFIG } = require('../utils/constants');

class BookingService {
  async acceptBookingWithTransaction(bookingId, creatorId, idempotencyKey = null) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      if (idempotencyKey) {
        const existingBooking = await Booking.findOne({ idempotencyKey }).session(session);
        if (existingBooking && existingBooking.status !== 'pending') {
          await session.commitTransaction();
          const client = await User.findById(existingBooking.client).session(session);
          return {
            booking: existingBooking,
            client,
            alreadyProcessed: true
          };
        }
      }

      const booking = await Booking.findOne({
        _id: bookingId,
        creator: creatorId,
        status: 'pending'
      }).session(session);

      if (!booking) {
        throw new ErrorHandler('Booking not found or cannot be accepted', 404);
      }

      booking.status = 'awaiting_payment';
      if (idempotencyKey) {
        booking.idempotencyKey = idempotencyKey;
      }
      await booking.save({ session });

      // Get client data for return
      const client = await User.findById(booking.client).session(session);

      // Notify client that booking was accepted
      await notificationService.createNotification({
        recipient: booking.client,
        type: 'booking_accepted',
        title: 'Booking Accepted',
        message: `Creator has accepted your booking request for "${booking.serviceTitle}". Please proceed to payment to start the project.`,
        booking: booking._id,
        link: `/bookings`
      });

      await session.commitTransaction();

      return {
        booking,
        client,
        alreadyProcessed: false
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async processBookingPayment(bookingId, clientId) {
    // Escrow must be real USDC in the client's wallet, not just a number in our records.
    // The client also pays the real network fee of the two transfers made at release (creator share and
    // MyArteLab fee), quoted from Switch now. It is held with the escrow and returned on refund.
    const due = await Booking.findOne({ _id: bookingId, client: clientId, status: 'awaiting_payment' }).select('amount creatorAmount platformFee').lean();
    let networkFee = 0;
    if (due) {
      networkFee = await settlementService.quoteNetworkFee(clientId, [due.creatorAmount, due.platformFee]);
      await settlementService.assertBacked(clientId, Number(due.amount) + networkFee);
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const booking = await Booking.findOne({
        _id: bookingId,
        client: clientId,
        status: 'awaiting_payment'
      }).session(session);

      if (!booking) {
        throw new ErrorHandler('Booking not found or not in awaiting payment status', 404);
      }

      const client = await User.findById(clientId).session(session);
      if (!client) {
        throw new ErrorHandler('Client not found', 404);
      }

      // Never charge an amount the client has not explicitly accepted. While a counter-offer is
      // unresolved, payment is blocked until the client accepts (accept-counter) or declines it.
      if (booking.counterProposal && booking.counterProposal.amount && !booking.counterProposal.applied) {
        throw new ErrorHandler(
          `This booking has a counter-offer of ${booking.counterProposal.amount} ${booking.currency} that you have not accepted or declined yet. Respond to the counter-offer before paying.`,
          409
        );
      }

      const ledgerService = require('./ledgerService');
      const amount = Number(booking.amount);
      if (!(amount > 0)) {
        throw new ErrorHandler('This booking has no valid amount to pay', 400);
      }
      if (!due || Number(due.amount) !== amount || Number(due.creatorAmount) !== Number(booking.creatorAmount)) {
        throw new ErrorHandler('The price of this booking just changed. Please review it and pay again.', 409);
      }
      const total = Math.round((amount + networkFee) * 1e6) / 1e6;

      // One definition of spendable balance, checked atomically in the same update that debits it:
      // wallet.balance − pendingWithdrawal. Escrow already paid for other bookings has been debited from
      // wallet.balance, so it is not subtracted a second time.
      const clientUpdate = await User.findOneAndUpdate(
        {
          _id: client._id,
          ...ledgerService.spendableAtLeast(total)
        },
        {
          $inc: {
            'wallet.balance': -total,
            'balance': -total,
            'wallet.pendingBalance': total,
            'pendingBalance': total
          },
          $set: {
            'wallet.lastUpdated': new Date(),
            'lastUpdated': new Date()
          }
        },
        {
          session,
          new: true
        }
      );

      if (!clientUpdate) {
        const available = ledgerService.getSpendableBalance(client);
        throw new ErrorHandler(
          `Insufficient balance. Required: ${total} ${booking.currency} (${amount} + ${networkFee} network fee), Available: ${available} ${booking.currency}`,
          400
        );
      }
      await require('./ledgerService').roundUserBalances(client._id, session);

      const timestamp = Date.now().toString(36).toUpperCase();
      const random = Math.random().toString(36).substring(2, 10).toUpperCase();
      const transactionId = `TXN-${timestamp}-${random}`;

      await Transaction.create(
        [
          {
            transactionId,
            user: client._id,
            type: 'payment',
            amount: booking.amount,
            currency: booking.currency,
            status: 'completed',
            booking: booking._id,
            description: `Escrow payment for ${booking.serviceTitle}`,
            completedAt: new Date()
          },
          ...(networkFee > 0 ? [{
            transactionId: `${transactionId}-NF`,
            user: client._id,
            type: 'network_fee',
            amount: networkFee,
            currency: booking.currency,
            status: 'completed',
            booking: booking._id,
            description: `Network fee for ${booking.serviceTitle}`,
            completedAt: new Date()
          }] : [])
        ],
        { session, ordered: true }
      );

      booking.networkFee = networkFee;
      booking.status = 'confirmed';
      booking.paymentStatus = 'paid';
      booking.paidAt = new Date();
      booking.escrowWallet.balance = booking.amount;
      await booking.save({ session });

      // Notify creator that payment was received
      await notificationService.createNotification({
        recipient: booking.creator,
        type: 'payment_received',
        title: 'Payment Received',
        message: `Client has paid for "${booking.serviceTitle}". Funds are held in escrow. You can now start working!`,
        booking: booking._id,
        link: `/bookings`
      });

      await session.commitTransaction();

      return {
        booking,
        client: clientUpdate
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async submitBookingDeliverable(bookingId, creatorId, deliverableData) {
    const booking = await Booking.findOne({
      _id: bookingId,
      creator: creatorId
    });

    if (!booking) {
      throw new ErrorHandler('Booking not found', 404);
    }

    // Check if booking is in the right state
    if (!['confirmed', 'in_progress'].includes(booking.status)) {
      throw new ErrorHandler(
        `Cannot submit deliverables. Booking status is '${booking.status}'. ` +
        `Must be 'confirmed' or 'in_progress'. Current status: ${booking.status}`,
        400
      );
    }

    booking.deliverables.push({
      ...deliverableData,
      uploadedAt: new Date()
    });

    booking.status = 'delivered';
    booking.lastSubmissionDate = new Date();
    await booking.save();

    // Notify client that work was delivered
    await notificationService.createNotification({
      recipient: booking.client,
      type: 'work_delivered',
      title: 'Work Delivered',
      message: `Creator has submitted deliverables for "${booking.serviceTitle}". Please review and approve to release funds.`,
      booking: booking._id,
      link: `/bookings`
    });

    return booking;
  }

  async releaseFundsWithTransaction(bookingId, clientId, reviewData = null) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const booking = await Booking.findOne({
        _id: bookingId,
        client: clientId
      })
        .populate('creator', 'wallet.address firstName lastName name email')
        .populate('client', 'firstName lastName name email')
        .session(session);

      if (!booking) {
        throw new ErrorHandler('Booking not found', 404);
      }

      if (booking.status !== 'delivered' && booking.status !== 'completed') {
        throw new ErrorHandler('Deliverables must be submitted before funds can be released', 400);
      }

      if (booking.paymentStatus !== 'paid' || booking.fundsReleased) {
        throw new ErrorHandler('Escrow funds for this booking are not available to release', 400);
      }

      if (booking.escrowWallet.balance < booking.amount) {
        throw new ErrorHandler('Insufficient funds in escrow', 400);
      }

      // Claim the release first so a repeated or concurrent release can never pay twice.
      const claimed = await Booking.updateOne(
        { _id: booking._id, paymentStatus: 'paid', fundsReleased: { $ne: true } },
        { $set: { fundsReleased: true } },
        { session }
      );
      if (claimed.modifiedCount !== 1) {
        throw new ErrorHandler('Escrow funds for this booking are not available to release', 400);
      }

      const creator = await User.findById(booking.creator._id).session(session);

      const creatorUpdate = await User.findOneAndUpdate(
        {
          _id: creator._id,
          __v: creator.__v
        },
        {
          $inc: {
            'wallet.balance': booking.creatorAmount,
            'balance': booking.creatorAmount,
            'wallet.totalEarnings': booking.creatorAmount,
            'totalEarnings': booking.creatorAmount,
            completedBookings: 1,
            __v: 1
          },
          $set: {
            'wallet.lastUpdated': new Date(),
            'lastUpdated': new Date()
          }
        },
        {
          session,
          new: true
        }
      );

      if (!creatorUpdate) {
        throw new ErrorHandler('Concurrent modification detected', 409);
      }

      const client = await User.findById(clientId).session(session);

      const escrowTaken = await User.findOneAndUpdate(
        // The client's escrow must really hold this amount. Otherwise the payout would come out of
        // money the client never put in escrow.
        // (the escrow also holds the network fee paid for the release transfers; it moves to the settlement)
        { _id: clientId, 'wallet.pendingBalance': { $gte: booking.amount + (booking.networkFee || 0) - 1e-9 } },
        {
          $inc: {
            'wallet.pendingBalance': -(booking.amount + (booking.networkFee || 0)),
            'pendingBalance': -(booking.amount + (booking.networkFee || 0))
          }
        },
        { session }
      );
      if (!escrowTaken) {
        throw new ErrorHandler('This payment is not fully held in escrow, so it cannot be released. Please contact support.', 409);
      }
      await require('./ledgerService').roundUserBalances(clientId, session);

      // Generate transaction ID
      const timestamp = Date.now().toString(36).toUpperCase();
      const random1 = Math.random().toString(36).substring(2, 10).toUpperCase();
      
      await Transaction.create(
        [
          {
            transactionId: `TXN-EARN-${timestamp}-${random1}`,
            user: creator._id,
            type: 'earning',
            amount: booking.creatorAmount,
            currency: booking.currency,
            status: 'completed',
            booking: booking._id,
            toAddress: creator.wallet.address,
            description: `Payment received for ${booking.serviceTitle}`,
            completedAt: new Date()
          }
        ],
        { session }
      );

      booking.fundsReleased = true;
      booking.fundsReleasedAt = new Date();
      booking.paymentStatus = 'released';
      booking.escrowWallet.balance = 0;
      booking.status = 'completed'; // Set status to completed when funds are released
      booking.completedAt = new Date();
      
      // Store review data if provided
      if (reviewData && reviewData.rating) {
        booking.review = {
          rating: reviewData.rating,
          comment: reviewData.comment || '',
          createdAt: new Date()
        };
      }
      
      await booking.save({ session });

      // Notify both parties
      await Promise.all([
        notificationService.createNotification({
          recipient: creator._id,
          type: 'booking_completed',
          title: 'Funds Released',
          message: `Funds have been released for "${booking.serviceTitle}". The project is now complete!`,
          booking: booking._id,
          link: `/wallet`
        }),
        notificationService.createNotification({
          recipient: clientId,
          type: 'booking_completed',
          title: 'Project Completed',
          message: `You have approved the work for "${booking.serviceTitle}". The project is now completed.`,
          booking: booking._id,
          link: `/bookings`
        })
      ]);

      // The USDC is still in the client's Switch wallet: record the on-chain payout in the same transaction.
      const settlementKey = await settlementService.record({
        kind: 'booking',
        ref: booking._id,
        client: clientId,
        creator: creator._id,
        amount: booking.amount,
        creatorAmount: booking.creatorAmount,
        platformFee: booking.platformFee,
        networkFee: booking.networkFee || 0
      }, session);

      await session.commitTransaction();
      settlementService.kick(settlementKey);
      
      // Create review record if review data was provided (outside transaction)
      if (reviewData && reviewData.rating) {
        try {
          const Review = require('../models/Review');
          await Review.create({
            booking: booking._id,
            reviewer: clientId,
            creator: creator._id,
            rating: reviewData.rating,
            comment: reviewData.comment || '',
            isPublished: true
          });
          
          // Update creator's average rating
          const creatorReviews = await Review.find({ creator: creator._id, isPublished: true });
          const avgRating = creatorReviews.reduce((sum, r) => sum + r.rating, 0) / creatorReviews.length;
          await User.findByIdAndUpdate(creator._id, { 
            rating: Math.round(avgRating * 10) / 10,
            reviewCount: creatorReviews.length
          });
          
          console.log(`[BookingService] Review created for booking ${bookingId}, creator rating updated to ${avgRating}`);
        } catch (reviewError) {
          console.error('[BookingService] Failed to create review:', reviewError.message);
          // Don't fail the whole operation if review creation fails
        }
      }

      return {
        booking,
        creator: creatorUpdate,
        client
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async refundBookingWithTransaction(bookingId, clientId, reason = 'Creator did not deliver') {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const booking = await Booking.findOne({
        _id: bookingId,
        client: clientId
      })
        .populate('creator', 'wallet.address firstName lastName name email')
        .populate('client', 'firstName lastName name email wallet')
        .session(session);

      if (!booking) {
        throw new ErrorHandler('Booking not found', 404);
      }

      // Can only refund paid bookings that haven't been completed
      if (booking.paymentStatus !== 'paid') {
        throw new ErrorHandler('No funds to refund - booking not paid', 400);
      }

      if (booking.status === 'completed' || booking.fundsReleased) {
        throw new ErrorHandler('Cannot refund - funds already released', 400);
      }

      // Only allow refund for bookings in these statuses
      const refundableStatuses = ['confirmed', 'in_progress', 'delivered', 'cancelled'];
      if (!refundableStatuses.includes(booking.status)) {
        throw new ErrorHandler(`Cannot refund booking with status '${booking.status}'`, 400);
      }

      const client = await User.findById(clientId).session(session);

      // Return everything the client paid: the price and the network fee (no transfer was made).
      const refundTotal = Math.round((booking.amount + (booking.networkFee || 0)) * 1e6) / 1e6;
      const refundedClient = await User.findOneAndUpdate(
        // Only money that is really held in escrow can be returned.
        { _id: client._id, __v: client.__v, 'wallet.pendingBalance': { $gte: refundTotal - 1e-9 } },
        {
          $inc: {
            'wallet.balance': refundTotal,
            'balance': refundTotal,
            'wallet.pendingBalance': -refundTotal,
            'pendingBalance': -refundTotal,
            __v: 1
          },
          $set: {
            'wallet.lastUpdated': new Date(),
            'lastUpdated': new Date()
          }
        },
        { session, new: true }
      );

      if (!refundedClient) {
        // Without this check a concurrent change to the client document would leave the booking marked
        // refunded while the client was never credited.
        if ((client.wallet?.pendingBalance || 0) < refundTotal - 1e-9) {
          throw new ErrorHandler('This payment is not held in escrow, so it cannot be refunded here. Please contact support.', 409);
        }
        throw new ErrorHandler('The client account changed while processing this refund. Nothing was refunded; please try again.', 409);
      }
      await require('./ledgerService').roundUserBalances(client._id, session);

      // Create refund transaction record
      const timestamp = Date.now().toString(36).toUpperCase();
      const random = Math.random().toString(36).substring(2, 10).toUpperCase();
      const transactionId = `TXN-REFUND-${timestamp}-${random}`;

      await Transaction.create(
        [{
          transactionId,
          user: client._id,
          type: 'refund',
          amount: refundTotal,
          currency: booking.currency,
          status: 'completed',
          booking: booking._id,
          description: `Refund for ${booking.serviceTitle} - ${reason}`,
          completedAt: new Date()
        }],
        { session }
      );

      // Update booking status
      booking.paymentStatus = 'refunded';
      booking.status = 'cancelled';
      booking.cancellationReason = reason;
      booking.cancelledAt = new Date();
      booking.escrowWallet.balance = 0;
      await booking.save({ session });

      // Notify both parties
      await Promise.all([
        notificationService.createNotification({
          recipient: client._id,
          type: 'booking_refunded',
          title: 'Booking Refunded',
          message: `You have been refunded ${Math.round((booking.amount + (booking.networkFee || 0)) * 1e6) / 1e6} ${booking.currency} for "${booking.serviceTitle}". Reason: ${reason}`,
          booking: booking._id,
          link: `/wallet`
        }),
        notificationService.createNotification({
          recipient: booking.creator._id,
          type: 'booking_refunded',
          title: 'Booking Refunded to Client',
          message: `The booking "${booking.serviceTitle}" has been refunded to the client. Reason: ${reason}`,
          booking: booking._id,
          link: `/bookings`
        })
      ]);

      await session.commitTransaction();

      return {
        booking,
        client: await User.findById(clientId)
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async createBookingWithValidation(bookingData, clientId, idempotencyKey = null) {
    const {
      creatorId,
      amount,
      serviceTitle,
      serviceDescription,
      category,
      currency,
      startDate,
      endDate,
      attachments,
      expectedDeliverables,
      metadata
    } = bookingData;

    if (amount < BOOKING_LIMITS.MIN_AMOUNT) {
      throw new ErrorHandler(`Minimum booking amount is ${BOOKING_LIMITS.MIN_AMOUNT} USDC`, 400);
    }

    if (amount > BOOKING_LIMITS.MAX_AMOUNT) {
      throw new ErrorHandler(`Maximum booking amount is ${BOOKING_LIMITS.MAX_AMOUNT} USDC`, 400);
    }

    if (idempotencyKey) {
      const existing = await Booking.findOne({ idempotencyKey });
      if (existing) {
        return { booking: existing, alreadyExists: true };
      }
    }

    const { isSelfAction } = require('../utils/ownershipHelper');
    if (isSelfAction(clientId, creatorId)) {
      throw new ErrorHandler('You cannot book yourself for a creative project', 400);
    }

    const creator = await User.findById(creatorId);
    if (!creator || creator.role !== 'creator') {
      throw new ErrorHandler('Creator not found', 404);
    }

    // No balance check at booking creation - payment happens after creator accepts
    const platformCommission = PLATFORM_CONFIG.COMMISSION_RATE;
    const platformFee = (amount * platformCommission) / 100;
    const creatorAmount = amount - platformFee;

    const { v4: uuidv4 } = require('uuid');
    const bookingId = `BKG-${uuidv4().substring(0, 8).toUpperCase()}`;

    const newBookingPayload = {
      bookingId,
      client: clientId,
      creator: creatorId,
      serviceTitle,
      serviceDescription,
      category,
      amount,
      currency: currency || 'USDC',
      platformCommission,
      platformFee,
      creatorAmount,
      startDate,
      endDate,
      attachments: attachments || [],
      expectedDeliverables: expectedDeliverables || [],
      metadata: metadata || {},
      escrowWallet: {
        address: `escrow-${bookingId}`,
        balance: 0 // Balance is 0 until payment is processed
      }
    };

    // Only include idempotencyKey if it has a value to avoid null duplicate key errors
    if (idempotencyKey) {
      newBookingPayload.idempotencyKey = idempotencyKey;
    }

    const booking = await Booking.create(newBookingPayload);

    // CRITICAL: Double-charging fix. We no longer deduct balance during creation.
    // The client only pays after the creator accepts and the client explicitly calls /pay.
    console.log(`[BookingService] Booking ${bookingId} created. No funds deducted yet.`);

    return { booking, alreadyExists: false };
  }
}

module.exports = new BookingService();
