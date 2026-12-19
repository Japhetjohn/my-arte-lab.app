const Booking = require('../models/Booking');
const Project = require('../models/Project');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const mongoose = require('mongoose');

class EscrowMonitoringService {
    constructor() {
        this.isRunning = false;
        this.interval = null;
        this.REFUND_THRESHOLD_DAYS = 2;
    }

    /**
     * Start monitoring for stagnant escrowed funds
     */
    start() {
        if (this.isRunning) {
            console.log('[Escrow Monitoring] Already running');
            return;
        }

        console.log('🚀 [Escrow Monitoring] Starting auto-refund detection...');
        console.log(`   Checking for unsubmitted deliverables after ${this.REFUND_THRESHOLD_DAYS} days\n`);

        this.isRunning = true;

        // Check every hour
        this.interval = setInterval(() => {
            this.checkAllStagnantEscrows();
        }, 3600000); // 1 hour

        // Run first check after a short delay
        setTimeout(() => this.checkAllStagnantEscrows(), 5000);
    }

    stop() {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }
        this.isRunning = false;
        console.log('⏹️  [Escrow Monitoring] Stopped');
    }

    async checkAllStagnantEscrows() {
        try {
            await this.checkStagnantBookings();
            await this.checkStagnantProjects();
        } catch (error) {
            console.error('[Escrow Monitoring] Error in master check:', error.message);
        }
    }

    async checkStagnantBookings() {
        const thresholdDate = new Date();
        thresholdDate.setDate(thresholdDate.getDate() - this.REFUND_THRESHOLD_DAYS);

        const stagnantBookings = await Booking.find({
            status: { $in: ['confirmed', 'in_progress'] },
            paymentStatus: 'paid',
            paidAt: { $lt: thresholdDate },
            'deliverables.0': { $exists: false } // No deliverables submitted
        });

        for (const booking of stagnantBookings) {
            await this.refundBooking(booking);
        }
    }

    async checkStagnantProjects() {
        const thresholdDate = new Date();
        thresholdDate.setDate(thresholdDate.getDate() - this.REFUND_THRESHOLD_DAYS);

        const stagnantProjects = await Project.find({
            status: 'in_progress',
            paymentStatus: 'paid',
            paidAt: { $lt: thresholdDate },
            lastSubmissionDate: { $exists: false } // No submissions
        });

        for (const project of stagnantProjects) {
            await this.refundProject(project);
        }
    }

    async refundBooking(booking) {
        const session = await mongoose.startSession();
        session.startTransaction();

        try {
            console.log(`[Escrow Monitoring] Auto-refunding Booking: ${booking.bookingId}`);

            // Claim the booking first: only one run can move it out of paid escrow, so it is refunded once.
            const claimed = await Booking.findOneAndUpdate(
                { _id: booking._id, status: { $in: ['confirmed', 'in_progress'] }, paymentStatus: 'paid', 'deliverables.0': { $exists: false } },
                { $set: {
                    status: 'cancelled',
                    paymentStatus: 'refunded',
                    cancellationReason: `Auto-refunded: Creator failed to submit deliverables within ${this.REFUND_THRESHOLD_DAYS} days.`
                } },
                { session, new: true }
            );
            if (!claimed) {
                await session.abortTransaction();
                return;
            }

            const client = await User.findById(booking.client).session(session);
            if (client) {
                // Refund full amount to client
                client.wallet.balance += booking.amount;
                client.balance = (client.balance || 0) + booking.amount;
                client.wallet.pendingBalance -= booking.amount;
                client.pendingBalance = Math.max(0, (client.pendingBalance || 0) - booking.amount);
                await client.save({ session, validateBeforeSave: false });

                // Record refund transaction
                await Transaction.create([{
                    transactionId: `TXN-AUTOREFUND-BKG-${booking._id}`,
                    user: client._id,
                    type: 'refund',
                    amount: booking.amount,
                    currency: booking.currency,
                    status: 'completed',
                    booking: booking._id,
                    description: `Auto-refund for booking ${booking.bookingId} - Deliverables not submitted within ${this.REFUND_THRESHOLD_DAYS} days`,
                    completedAt: new Date()
                }], { session });
            }

            await session.commitTransaction();
            console.log(`   ✅ Refunded booking ${booking.bookingId} (${booking.amount} ${booking.currency})`);
        } catch (error) {
            await session.abortTransaction();
            console.error(`[Escrow Monitoring] Failed to refund booking ${booking._id}:`, error.message);
        } finally {
            session.endSession();
        }
    }

    async refundProject(project) {
        const session = await mongoose.startSession();
        session.startTransaction();

        try {
            console.log(`[Escrow Monitoring] Auto-refunding Project: ${project.title}`);

            // Claim the project first: only one run can move it out of paid escrow, so it is refunded once.
            const claimed = await Project.findOneAndUpdate(
                { _id: project._id, status: 'in_progress', paymentStatus: 'paid', lastSubmissionDate: { $exists: false } },
                { $set: { status: 'cancelled', paymentStatus: 'refunded' } },
                { session, new: true }
            );
            if (!claimed) {
                await session.abortTransaction();
                return;
            }

            // Find the accepted application to get the amount
            const Application = mongoose.model('Application');
            const application = await Application.findOne({
                projectId: project._id,
                status: 'accepted'
            }).session(session);

            if (!application) {
                console.error(`[Escrow Monitoring] Accepted application not found for project ${project._id}`);
                await session.abortTransaction();
                return;
            }

            const amount = application.proposedBudget.amount;
            const client = await User.findById(project.clientId).session(session);

            if (client) {
                client.wallet.balance += amount;
                client.balance = (client.balance || 0) + amount;
                client.wallet.pendingBalance -= amount;
                client.pendingBalance = Math.max(0, (client.pendingBalance || 0) - amount);
                await client.save({ session, validateBeforeSave: false });

                await Transaction.create([{
                    transactionId: `TXN-AUTOREFUND-PRJ-${project._id}`,
                    user: client._id,
                    type: 'refund',
                    amount: amount,
                    currency: application.proposedBudget.currency || 'USDC',
                    status: 'completed',
                    project: project._id,
                    description: `Auto-refund for project "${project.title}" - No submission within ${this.REFUND_THRESHOLD_DAYS} days`,
                    completedAt: new Date()
                }], { session });
            }

            await session.commitTransaction();
            console.log(`   ✅ Refunded project ${project._id} (${amount} USDC)`);
        } catch (error) {
            await session.abortTransaction();
            console.error(`[Escrow Monitoring] Failed to refund project ${project._id}:`, error.message);
        } finally {
            session.endSession();
        }
    }
}

const escrowMonitoringService = new EscrowMonitoringService();
module.exports = escrowMonitoringService;
