const mongoose = require('mongoose');
const settlementService = require('./settlementService');
const Project = require('../models/Project');
const Application = require('../models/Application');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Notification = require('../models/Notification');
const Booking = require('../models/Booking');
const { BOOKING_LIMITS, PLATFORM_CONFIG } = require('../utils/constants');

/** Days to deliver, from an opportunity's timing (used when it has no deadline). */
const TIMELINE_DAYS = { urgent: 3, '1-week': 7, '2-weeks': 14, '1-month': 30, '2-months': 60, '3-months': 90, flexible: 30 };
const { ErrorHandler } = require('../utils/errorHandler');
const notificationService = require('./notificationService');

class ProjectService {
  /**
   * Accept a proposal: the opportunity becomes a Booking (awaiting the client's escrow payment), so
   * payment, delivery and approval all run through the tested booking flow. One transaction:
   * application accepted + booking created + project marked 'booked'. No money moves here.
   */
  async acceptApplicationWithTransaction(applicationId, clientId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    let result;

    try {
      const application = await Application.findById(applicationId)
        .populate('projectId')
        .populate('creatorId', 'firstName lastName email name')
        .session(session);

      if (!application) {
        throw new ErrorHandler('Application not found', 404);
      }

      const project = application.projectId;
      if (!project) {
        throw new ErrorHandler('This opportunity no longer exists', 404);
      }

      // Handle both populated and unpopulated clientId
      const projectClientId = project.clientId._id ? project.clientId._id.toString() : project.clientId.toString();
      if (projectClientId !== clientId.toString()) {
        throw new ErrorHandler('Unauthorized to accept this application', 403);
      }

      if (application.status !== 'pending') {
        throw new ErrorHandler('Application has already been processed', 400);
      }
      if (project.status !== 'open') {
        throw new ErrorHandler('This opportunity is no longer taking proposals', 400);
      }

      const amount = Number(application.proposedBudget.amount);
      if (!(amount >= BOOKING_LIMITS.MIN_AMOUNT) || amount > BOOKING_LIMITS.MAX_AMOUNT) {
        throw new ErrorHandler(
          `Bookings must be between ${BOOKING_LIMITS.MIN_AMOUNT} and ${BOOKING_LIMITS.MAX_AMOUNT} USDC`,
          400
        );
      }

      const platformCommission = PLATFORM_CONFIG.COMMISSION_RATE;
      const platformFee = (amount * platformCommission) / 100;
      const creatorAmount = amount - platformFee;
      const startDate = new Date();
      const endDate = project.deadline && new Date(project.deadline) > startDate
        ? new Date(project.deadline)
        : new Date(startDate.getTime() + (TIMELINE_DAYS[project.timeline] || 30) * 86400000);
      const { v4: uuidv4 } = require('uuid');
      const bookingId = `BKG-${uuidv4().substring(0, 8).toUpperCase()}`;

      const [booking] = await Booking.create(
        [
          {
            bookingId,
            // One booking per accepted proposal, even if the request is repeated.
            idempotencyKey: `project-application-${application._id}`,
            client: clientId,
            creator: application.creatorId._id,
            serviceTitle: project.title,
            serviceDescription: project.description,
            category: project.category,
            amount,
            currency: application.proposedBudget.currency || 'USDC',
            platformCommission,
            platformFee,
            creatorAmount,
            startDate,
            endDate,
            status: 'awaiting_payment',
            paymentStatus: 'pending',
            metadata: { notes: `From opportunity ${project._id}` },
            escrowWallet: { address: `escrow-${bookingId}`, balance: 0 }
          }
        ],
        { session }
      );

      application.status = 'accepted';
      application.acceptedAt = new Date();
      await application.save({ session });

      project.selectedCreatorId = application.creatorId._id;
      project.acceptedAmount = amount;
      project.status = 'booked';
      project.booking = booking._id;
      await project.save({ session });

      await session.commitTransaction();
      result = { application, project, booking };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }

    // Tell both sides where the work continues (after the commit, so nothing is announced that didn't happen).
    const { application, project, booking } = result;
    const creatorName = application.creatorId.name || `${application.creatorId.firstName || ''} ${application.creatorId.lastName || ''}`.trim() || 'the creator';
    await Promise.all([
      notificationService.createNotification({
        recipient: application.creatorId._id,
        sender: clientId,
        type: 'project_application_accepted',
        title: 'Proposal accepted',
        message: `"${project.title}" moved to Bookings. Work starts once the client funds escrow.`,
        project: project._id,
        booking: booking._id,
        link: `/bookings/${booking._id}`
      }),
      notificationService.createNotification({
        recipient: clientId,
        sender: application.creatorId._id,
        type: 'project_application_accepted',
        title: 'Moved to Bookings',
        message: `"${project.title}" is now a booking with ${creatorName}. Fund escrow to start.`,
        project: project._id,
        booking: booking._id,
        link: `/bookings/${booking._id}`
      })
    ]);

    return result;
  }

  async processProjectPayment(projectId, clientId) {
    // Escrow must be real USDC in the client's wallet, not just a number in our records.
    const accepted = await Application.findOne({ projectId, status: 'accepted' }).select('proposedBudget').lean();
    const owner = await Project.findOne({ _id: projectId, clientId, status: 'awaiting_payment' }).select('platformCommission').lean();
    // The client also pays the real network fee of the two release transfers, quoted from Switch now.
    let networkFee = 0;
    let quotedAmount = null;
    if (owner && accepted) {
      quotedAmount = Number(accepted.proposedBudget?.amount);
      const fee = (quotedAmount * owner.platformCommission) / 100;
      networkFee = await settlementService.quoteNetworkFee(clientId, [quotedAmount - fee, fee]);
      await settlementService.assertBacked(clientId, quotedAmount + networkFee);
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const project = await Project.findOne({
        _id: projectId,
        clientId: clientId,
        status: 'awaiting_payment'
      }).session(session);

      if (!project) {
        throw new ErrorHandler('Project not found or not in awaiting payment status', 404);
      }

      const application = await Application.findOne({
        projectId: project._id,
        status: 'accepted'
      }).session(session);

      if (!application) {
        throw new ErrorHandler('Accepted application not found', 400);
      }

      const client = await User.findById(clientId).session(session);
      const projectAmount = application.proposedBudget.amount;

      const ledgerService = require('./ledgerService');
      if (!(Number(projectAmount) > 0)) {
        throw new ErrorHandler('This project has no valid accepted amount to pay', 400);
      }
      if (quotedAmount === null || Number(projectAmount) !== quotedAmount) {
        throw new ErrorHandler('The price of this project just changed. Please review it and pay again.', 409);
      }
      const total = Math.round((Number(projectAmount) + networkFee) * 1e6) / 1e6;

      // One definition of spendable balance (wallet.balance − pendingWithdrawal), checked atomically in
      // the same update that debits it. Escrow already paid elsewhere was debited from wallet.balance
      // when it was paid, so it is not subtracted a second time.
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
          `Insufficient balance. Required: ${total} USDC (${projectAmount} + ${networkFee} network fee), Available: ${available} USDC`,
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
            amount: projectAmount,
            currency: application.proposedBudget.currency || 'USDC',
            status: 'completed',
            project: project._id,
            description: `Escrow payment for project "${project.title}"`,
            completedAt: new Date()
          },
          ...(networkFee > 0 ? [{
            transactionId: `${transactionId}-NF`,
            user: client._id,
            type: 'network_fee',
            amount: networkFee,
            currency: application.proposedBudget.currency || 'USDC',
            status: 'completed',
            project: project._id,
            description: `Network fee for project "${project.title}"`,
            completedAt: new Date()
          }] : [])
        ],
        { session, ordered: true }
      );
      project.networkFee = networkFee;

      project.status = 'in_progress';
      project.paymentStatus = 'paid';
      project.paidAt = new Date();

      // Calculate and store fee info on project
      project.platformFee = (projectAmount * project.platformCommission) / 100;
      project.creatorAmount = projectAmount - project.platformFee;

      await project.save({ session });

      // Notify creator that payment was received
      await notificationService.createNotification({
        recipient: project.selectedCreatorId,
        type: 'payment_received',
        title: 'Project Payment Received',
        message: `Client has paid for project "${project.title}". Funds are held in escrow. You can now start working!`,
        project: project._id,
        link: `/projects`
      });

      await session.commitTransaction();

      return {
        project,
        client: clientUpdate
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async submitProjectDeliverable(projectId, creatorId, deliverableData) {
    const project = await Project.findOne({
      _id: projectId,
      selectedCreatorId: creatorId,
      status: 'in_progress'
    });

    if (!project) {
      throw new ErrorHandler('Project not found or not in a state to submit work', 404);
    }

    project.attachments.push({
      ...deliverableData,
      uploadedAt: new Date()
    });

    project.status = 'delivered';
    project.lastSubmissionDate = new Date();
    await project.save();

    // Notify client that work was delivered
    await notificationService.createNotification({
      recipient: project.clientId,
      type: 'work_delivered',
      title: 'Project Deliverables Submitted',
      message: `Creator has submitted deliverables for "${project.title}". Please review and approve to release funds.`,
      project: project._id,
      link: `/projects`
    });

    return project;
  }

  /**
   * Release funds to creator when project is completed
   * Similar to booking fund release
   */
  async releaseFundsWithTransaction(projectId, clientId) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const project = await Project.findOne({
        _id: projectId,
        clientId: clientId
      })
        .populate('selectedCreatorId', 'wallet.address name email firstName lastName')
        .populate('clientId', 'name firstName lastName')
        .session(session);

      if (!project) {
        throw new ErrorHandler('Project not found', 404);
      }

      if (project.status === 'completed' || project.paymentStatus === 'released') {
        throw new ErrorHandler('Payment for this project was already released', 409);
      }
      if (project.status !== 'delivered') {
        throw new ErrorHandler('Project must be delivered before releasing funds', 400);
      }

      // Get the accepted application to find the amount
      const application = await Application.findOne({
        projectId: project._id,
        status: 'accepted'
      }).session(session);

      if (!application) {
        throw new ErrorHandler('Accepted application not found', 404);
      }

      const projectAmount = application.proposedBudget.amount;

      // Use stored fee info or calculate on the fly
      const platformFee = project.platformFee || (projectAmount * project.platformCommission) / 100;
      const creatorAmount = project.creatorAmount || (projectAmount - platformFee);

      // Claim the release before moving money: only a delivered, unreleased project moves to completed,
      // so a repeated or concurrent release can never pay the creator twice.
      const claimed = await Project.findOneAndUpdate(
        { _id: project._id, status: 'delivered', paymentStatus: { $ne: 'released' } },
        { $set: { status: 'completed', paymentStatus: 'released', completedAt: new Date() } },
        { session, new: true }
      );
      if (!claimed) {
        throw new ErrorHandler('Payment for this project was already released', 409);
      }
      project.status = claimed.status;
      project.paymentStatus = claimed.paymentStatus;
      project.completedAt = claimed.completedAt;

      const creator = await User.findById(project.selectedCreatorId._id).session(session);

      // Add funds to creator's wallet
      const creatorUpdate = await User.findOneAndUpdate(
        {
          _id: creator._id,
          __v: creator.__v
        },
        {
          $inc: {
            'wallet.balance': creatorAmount,
            'balance': creatorAmount,
            'wallet.totalEarnings': creatorAmount,
            'totalEarnings': creatorAmount,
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

      // Remove from client's pending balance
      const escrowTaken = await User.findOneAndUpdate(
        // The client's escrow must really hold this amount. Otherwise the payout would come out of
        // money the client never put in escrow.
        { _id: clientId, 'wallet.pendingBalance': { $gte: projectAmount + (project.networkFee || 0) - 1e-9 } },
        {
          $inc: {
            'wallet.pendingBalance': -(projectAmount + (project.networkFee || 0)),
            'pendingBalance': -(projectAmount + (project.networkFee || 0))
          }
        },
        { session }
      );
      if (!escrowTaken) {
        throw new ErrorHandler('This payment is not fully held in escrow, so it cannot be released. Please contact support.', 409);
      }
      await require('./ledgerService').roundUserBalances(clientId, session);

      const timestamp = Date.now().toString(36).toUpperCase();
      const random = Math.random().toString(36).substring(2, 10).toUpperCase();

      // Create earning transaction for creator
      await Transaction.create(
        [
          {
            transactionId: `TXN-${timestamp}-${random}-EARN`,
            user: creator._id,
            type: 'earning',
            amount: creatorAmount,
            currency: application.proposedBudget.currency || 'USDC',
            status: 'completed',
            project: project._id,
            toAddress: creator.wallet.address,
            description: `Payment received for project "${project.title}"`,
            completedAt: new Date()
          }
        ],
        { session }
      );

      // Notify both parties
      await Promise.all([
        notificationService.createNotification({
          recipient: creator._id,
          type: 'project_completed',
          title: 'Project Funds Released',
          message: `Funds have been released for project "${project.title}". The project is now complete!`,
          project: project._id,
          link: `/wallet`
        }),
        notificationService.createNotification({
          recipient: clientId,
          type: 'project_completed',
          title: 'Project Completed',
          message: `You have approved the work for project "${project.title}". The project is now completed.`,
          project: project._id,
          link: `/projects`
        })
      ]);

      const settlementKey = await settlementService.record({
        kind: 'project',
        ref: project._id,
        client: clientId,
        creator: creator._id,
        amount: projectAmount,
        creatorAmount,
        platformFee,
        networkFee: project.networkFee || 0
      }, session);

      await session.commitTransaction();
      settlementService.kick(settlementKey);

      return {
        project,
        creator: creatorUpdate,
        amount: creatorAmount,
        platformFee
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }
}

module.exports = new ProjectService();
