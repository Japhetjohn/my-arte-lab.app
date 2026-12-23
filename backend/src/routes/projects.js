const express = require('express');
const router = express.Router();

/**
 * Bad input (a value the form should not have sent, or a malformed id) is the caller's mistake: 400 with
 * the reason. Anything else is ours: 500 with a plain message and no internal details.
 */
function sendFailure(res, error, message) {
  if (error && error.name === 'ValidationError') {
    const reason = Object.values(error.errors || {}).map((e) => e.message).join(', ');
    return res.status(400).json({ success: false, message: reason || message });
  }
  if (error && error.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'Invalid ID format' });
  }
  return res.status(500).json({ success: false, message });
}
const mongoose = require('mongoose');
const { protect, optionalAuth } = require('../middleware/auth');
const Project = require('../models/Project');
const { isUserVerified } = require('../utils/verificationHelper');

const CLIENT_FIELDS = 'firstName lastName avatar name verificationSubscription';
const HIRED = ['awaiting_payment', 'in_progress', 'delivered', 'completed', 'booked'];

/**
 * What creators see about the client on an opportunity: the verified badge, how many opportunities
 * they've posted and how many of those they hired someone for. (Never the client's private details.)
 */
async function withClientCredibility(projects) {
  const list = projects.map((p) => (typeof p.toJSON === 'function' ? p.toJSON() : p));
  const ids = [...new Set(list.map((p) => String(p.clientId?._id || p.clientId || '')).filter((id) => mongoose.Types.ObjectId.isValid(id)))];
  const stats = ids.length
    ? await Project.aggregate([
      { $match: { clientId: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } } },
      { $group: { _id: '$clientId', posted: { $sum: 1 }, hired: { $sum: { $cond: [{ $in: ['$status', HIRED] }, 1, 0] } } } }
    ])
    : [];
  const byClient = new Map(stats.map((r) => [String(r._id), { posted: r.posted, hired: r.hired }]));
  for (const p of list) {
    const c = p.clientId;
    if (!c || typeof c !== 'object') continue;
    c.isVerified = isUserVerified({ _id: c._id, verificationSubscription: c.verificationSubscription });
    delete c.verificationSubscription;
    delete c.email;
    c.stats = byClient.get(String(c._id)) || { posted: 0, hired: 0 };
  }
  return list;
}
const Application = require('../models/Application');
const User = require('../models/User');
const Notification = require('../models/Notification');
const projectService = require('../services/projectService');

// Get all projects (public, with optional filters)
router.get('/', optionalAuth, async (req, res) => {
  try {
    const { category, minBudget, maxBudget, timeline, projectType, search } = req.query;

    let query = { status: 'open', visibility: 'public' };

    if (category) query.category = category;
    if (projectType) query.projectType = projectType;
    if (timeline) query.timeline = timeline;

    if (minBudget || maxBudget) {
      query['budget.min'] = {};
      if (minBudget) query['budget.min'].$gte = Number(minBudget);
      if (maxBudget) query['budget.max'].$lte = Number(maxBudget);
    }

    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }

    const projects = await Project.find(query)
      .populate('clientId', CLIENT_FIELDS)
      .sort({ createdAt: -1 })
      .limit(100);

    res.json({
      success: true,
      data: { projects: await withClientCredibility(projects) }
    });
  } catch (error) {
    console.error('Error fetching projects:', error);
    sendFailure(res, error, 'Failed to fetch projects');
  }
});

// A client's public profile, for creators deciding whether to trust them: who they are, the badge,
// how they hire and pay on MyArteLab, and their open opportunities. No contact details or amounts.
router.get('/client/:clientId', optionalAuth, async (req, res) => {
  try {
    const { clientId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(clientId)) return res.status(404).json({ success: false, message: 'Client not found' });
    const User = require('../models/User');
    const Booking = require('../models/Booking');
    const client = await User.findOne({ _id: clientId, isActive: { $ne: false } })
      .select('firstName lastName name avatar bio location countryCode createdAt lastActive isEmailVerified role verificationSubscription')
      .lean();
    if (!client) return res.status(404).json({ success: false, message: 'Client not found' });
    const id = client._id;
    const [projectStats, bookingStats, open] = await Promise.all([
      Project.aggregate([
        { $match: { clientId: id } },
        { $group: {
          _id: null,
          posted: { $sum: 1 },
          hired: { $sum: { $cond: [{ $in: ['$status', HIRED] }, 1, 0] } },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
          paid: { $sum: { $cond: [{ $in: ['$paymentStatus', ['paid', 'released']] }, 1, 0] } }
        } }
      ]),
      Booking.aggregate([
        { $match: { client: id } },
        { $group: {
          _id: null,
          paid: { $sum: { $cond: [{ $in: ['$paymentStatus', ['paid', 'released']] }, 1, 0] } },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
          disputes: { $sum: { $cond: [{ $or: [{ $eq: ['$status', 'disputed'] }, { $gt: ['$disputedAt', null] }] }, 1, 0] } }
        } }
      ]),
      Project.find({ clientId: id, status: 'open' }).sort({ createdAt: -1 }).limit(20)
        .select('title category budget timeline deadline createdAt applicationsCount').lean()
    ]);
    const p = projectStats[0] || {};
    const b = bookingStats[0] || {};
    res.json({
      success: true,
      data: {
        client: {
          id,
          name: client.name || `${client.firstName || ''} ${client.lastName || ''}`.trim(),
          firstName: client.firstName,
          lastName: client.lastName,
          avatar: client.avatar,
          bio: client.bio || '',
          location: [client.location?.city, client.location?.country].filter(Boolean).join(', '),
          memberSince: client.createdAt,
          lastActive: client.lastActive || null,
          emailConfirmed: !!client.isEmailVerified,
          isVerified: isUserVerified(client),
          isCreator: client.role === 'creator'
        },
        stats: {
          posted: p.posted || 0,
          hired: p.hired || 0,
          completed: (p.completed || 0) + (b.completed || 0),
          paymentsMade: (p.paid || 0) + (b.paid || 0),
          disputes: b.disputes || 0
        },
        openOpportunities: open
      }
    });
  } catch (error) {
    console.error('Error fetching client profile:', error);
    sendFailure(res, error, 'Failed to fetch client');
  }
});

// Get my projects (projects I posted AND projects where I'm the creator)
router.get('/my/posted', protect, async (req, res) => {
  try {
    // Get projects I posted OR projects where I'm the selected creator
    const projects = await Project.find({
      $or: [
        { clientId: req.user._id },
        { selectedCreatorId: req.user._id }
      ]
    })
      .populate('clientId', 'firstName lastName avatar email')
      .populate('selectedCreatorId', 'firstName lastName avatar')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      data: { projects }
    });
  } catch (error) {
    console.error('Error fetching my projects:', error);
    sendFailure(res, error, 'Failed to fetch projects');
  }
});

// Get my applications (applications I submitted)
router.get('/my/applications', protect, async (req, res) => {
  try {
    const applications = await Application.findByCreator(req.user._id);

    res.json({
      success: true,
      data: { applications }
    });
  } catch (error) {
    console.error('Error fetching applications:', error);
    sendFailure(res, error, 'Failed to fetch applications');
  }
});

// Accept/reject application (project owner only)
router.patch('/applications/:id', protect, async (req, res) => {
  try {
    const { status, reviewNotes } = req.body;

    if (!['accepted', 'rejected'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status'
      });
    }

    if (status === 'accepted') {
      // Use projectService for payment/escrow transaction
      try {
        const result = await projectService.acceptApplicationWithTransaction(
          req.params.id,
          req.user._id
        );

        // The service created the booking and notified both sides.
        const { application, project, booking } = result;

        // Notify other applicants that project is closed
        const otherApplications = await Application.find({
          projectId: project._id,
          _id: { $ne: application._id }
        });

        for (const app of otherApplications) {
          app.status = 'rejected';
          await app.save();

          await Notification.createNotification({
            recipient: app.creatorId,
            sender: req.user._id,
            type: 'project_application_rejected',
            title: 'Project Update',
            message: `Another creator was selected for "${project.title}".`,
            link: `/projects`,
            metadata: {
              projectId: project._id,
              applicationId: app._id,
              actionUrl: `/projects`
            }
          });
        }

        res.json({
          success: true,
          message: 'Proposal accepted. It moved to Bookings.',
          data: { application, project, booking }
        });
      } catch (serviceError) {
        console.error('Error in acceptApplicationWithTransaction:', serviceError);
        return res.status(400).json({
          success: false,
          message: serviceError.message || 'Failed to accept application'
        });
      }
    } else {
      // Handle rejection
      const application = await Application.findById(req.params.id)
        .populate('projectId');

      if (!application) {
        return res.status(404).json({
          success: false,
          message: 'Application not found'
        });
      }

      // Check ownership
      const project = application.projectId;
      const clientId = project.clientId._id ? project.clientId._id.toString() : project.clientId.toString();
      if (clientId !== req.user._id.toString()) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized'
        });
      }

      application.status = 'rejected';
      if (reviewNotes) application.reviewNotes = reviewNotes;
      await application.save();

      // Notify creator
      await Notification.createNotification({
        recipient: application.creatorId,
        sender: req.user._id,
        type: 'project_application_rejected',
        title: 'Proposal Update',
        message: `Your proposal for "${project.title}" was not selected.`,
        link: `/projects`,
        metadata: {
          projectId: project._id,
          applicationId: application._id,
          actionUrl: `/projects`
        }
      });

      res.json({
        success: true,
        message: 'Application rejected',
        data: { application }
      });
    }
  } catch (error) {
    console.error('Error updating application:', error);
    sendFailure(res, error, 'Failed to update application');
  }
});

// Get single project by ID
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({
        success: false,
        message: 'Project not found'
      });
    }

    const project = await Project.findById(req.params.id)
      .populate('clientId', CLIENT_FIELDS)
      .populate('selectedCreatorId', 'firstName lastName avatar category');

    if (!project) {
      return res.status(404).json({
        success: false,
        message: 'Project not found'
      });
    }

    // Increment view count
    await project.incrementViews();

    // Check if current user has applied (if authenticated)
    let hasApplied = false;
    if (req.user) {
      hasApplied = await Application.checkExistingApplication(project._id, req.user._id);
    }

    // Project messages are private to the client and the hired creator: this route is public.
    const plain = project.toObject();
    const viewerId = req.user ? req.user._id.toString() : '';
    const ownerId = plain.clientId && plain.clientId._id ? plain.clientId._id.toString() : String(plain.clientId || '');
    const hiredId = plain.selectedCreatorId && plain.selectedCreatorId._id
      ? plain.selectedCreatorId._id.toString()
      : String(plain.selectedCreatorId || '');
    if (!viewerId || (viewerId !== ownerId && viewerId !== hiredId)) {
      delete plain.messages;
    }

    const [withClient] = await withClientCredibility([plain]);
    res.json({
      success: true,
      data: {
        project: withClient,
        hasApplied
      }
    });
  } catch (error) {
    console.error('Error fetching project:', error);
    sendFailure(res, error, 'Failed to fetch project');
  }
});

// Create new project (clients only or any user)
router.post('/', protect, async (req, res) => {
  try {
    const {
      title, description, category, budget, timeline, deadline,
      skillsRequired, deliverables, projectType, coverImage
    } = req.body;

    // Validation
    if (!title || !description || !category || !budget || !timeline) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields'
      });
    }

    if (budget.min > budget.max) {
      return res.status(400).json({
        success: false,
        message: 'Minimum budget cannot be greater than maximum budget'
      });
    }

    const project = new Project({
      title,
      description,
      category,
      budget,
      timeline,
      deadline: deadline ? new Date(deadline) : null,
      skillsRequired: skillsRequired || [],
      deliverables: deliverables || [],
      projectType: projectType || 'one-time',
      coverImage: coverImage || null,
      clientId: req.user._id
    });

    await project.save();

    const populatedProject = await Project.findById(project._id)
      .populate('clientId', 'firstName lastName avatar email name');

    res.status(201).json({
      success: true,
      message: 'Project created successfully',
      data: { project: populatedProject }
    });
  } catch (error) {
    console.error('Error creating project:', error);
    sendFailure(res, error, 'Failed to create project');
  }
});

// Update project
router.patch('/:id', protect, async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);

    if (!project) {
      return res.status(404).json({
        success: false,
        message: 'Project not found'
      });
    }

    // Check if user owns this project (handle both populated and unpopulated cases)
    const clientId = project.clientId._id ? project.clientId._id.toString() : project.clientId.toString();
    if (clientId !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Unauthorized to update this project'
      });
    }

    const allowedUpdates = ['title', 'description', 'category', 'budget', 'timeline', 'deadline', 'skillsRequired', 'deliverables', 'status'];
    const updates = Object.keys(req.body);
    const isValidUpdate = updates.every(update => allowedUpdates.includes(update));

    if (!isValidUpdate) {
      return res.status(400).json({
        success: false,
        message: 'Invalid updates'
      });
    }

    updates.forEach(update => project[update] = req.body[update]);
    await project.save();

    res.json({
      success: true,
      message: 'Project updated successfully',
      data: { project }
    });
  } catch (error) {
    console.error('Error updating project:', error);
    sendFailure(res, error, 'Failed to update project');
  }
});

// Get applications for a project (owner sees all, creator sees their own)
router.get('/:id/applications', protect, async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);

    if (!project) {
      return res.status(404).json({
        success: false,
        message: 'Project not found'
      });
    }

    // Handle both populated and unpopulated clientId
    const clientId = project.clientId._id ? project.clientId._id.toString() : project.clientId.toString();
    const isOwner = clientId === req.user._id.toString();
    const isCreator = req.user.role === 'creator';

    if (!isOwner && !isCreator) {
      return res.status(403).json({
        success: false,
        message: 'Unauthorized to view applications'
      });
    }

    let applications;
    if (isOwner) {
      // Owner sees all applications
      applications = await Application.findByProject(req.params.id);
    } else {
      // Creator sees only their own application
      applications = await Application.find({ 
        projectId: req.params.id, 
        creatorId: req.user._id 
      }).populate('creatorId', 'firstName lastName name avatar email category portfolio rating isEmailVerified');
    }

    res.json({
      success: true,
      data: { applications }
    });
  } catch (error) {
    console.error('Error fetching applications:', error);
    sendFailure(res, error, 'Failed to fetch applications');
  }
});

// Apply to project (creators)
router.post('/:id/apply', protect, async (req, res) => {
  try {
    const { coverLetter, proposedBudget, proposedTimeline, portfolioLinks } = req.body;

    if (!coverLetter || !proposedBudget || !proposedTimeline) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields'
      });
    }

    const project = await Project.findById(req.params.id);

    if (!project) {
      return res.status(404).json({
        success: false,
        message: 'Project not found'
      });
    }

    if (project.status !== 'open') {
      return res.status(400).json({
        success: false,
        message: 'This project is no longer accepting applications'
      });
    }

    if (project.clientId && project.clientId.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You cannot send a proposal to your own opportunity'
      });
    }

    // Check if user already applied
    const hasApplied = await Application.checkExistingApplication(project._id, req.user._id);
    if (hasApplied) {
      return res.status(400).json({
        success: false,
        message: 'You have already applied to this project'
      });
    }

    const application = new Application({
      projectId: project._id,
      creatorId: req.user._id,
      coverLetter,
      proposedBudget,
      proposedTimeline,
      portfolioLinks: portfolioLinks || []
    });

    await application.save();
    await project.incrementApplications();

    const populatedApplication = await Application.findById(application._id)
      .populate('creatorId', 'firstName lastName avatar category');

    // Populate project with client details for notification
    await project.populate('clientId', 'firstName lastName email');

    // Create notification for project owner
    await Notification.createNotification({
      recipient: project.clientId._id,
      sender: req.user._id,
      type: 'project_application_received',
      title: 'New Project Application',
      message: `${req.user.name} has applied to your project "${project.title}" with a proposed budget of ${proposedBudget.amount} ${proposedBudget.currency}`,
      link: `/projects`,
      project: project._id,
      metadata: {
        projectId: project._id,
        projectTitle: project.title,
        proposedBudget: proposedBudget.amount,
        currency: proposedBudget.currency,
        applicationId: application._id
      }
    });

    res.status(201).json({
      success: true,
      message: 'Application submitted successfully',
      data: { application: populatedApplication }
    });
  } catch (error) {
    console.error('Error applying to project:', error);

    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'You have already applied to this project'
      });
    }

    sendFailure(res, error, 'Failed to submit application');
  }
});

// Pay for project (clients only)
router.post('/:id/pay', protect, async (req, res) => {
  try {
    const result = await projectService.processProjectPayment(req.params.id, req.user._id);
    const { project, client } = result;

    // Notify creator that payment is received and work can start
    await Notification.createNotification({
      recipient: project.selectedCreatorId,
      sender: client._id,
      type: 'project_started',
      title: 'Project Payment Received',
      message: `${client.firstName} ${client.lastName} has paid for project "${project.title}". You can now start the work.`,
      link: `/projects`,
      project: project._id,
      metadata: {
        projectId: project._id,
        projectTitle: project.title,
        amount: project.amount
      }
    });

    res.json({
      success: true,
      message: 'Payment successful. Project is now in progress.',
      data: { project }
    });
  } catch (error) {
    console.error('Error processing project payment:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to process payment'
    });
  }
});

// Submit project deliverable (creators only)
router.post('/:id/submit', protect, async (req, res) => {
  try {
    const { url, message } = req.body;

    if (!url) {
      return res.status(400).json({
        success: false,
        message: 'Deliverable URL is required'
      });
    }

    const project = await projectService.submitProjectDeliverable(
      req.params.id,
      req.user._id,
      { url, filename: 'Deliverable', uploadedAt: new Date() }
    );

    // Notify client that work has been delivered
    await Notification.createNotification({
      recipient: project.clientId,
      sender: req.user._id,
      type: 'project_delivered',
      title: 'Project Work Delivered',
      message: `${req.user.name} has submitted deliverables for project "${project.title}". Please review it.`,
      link: `/projects`,
      project: project._id,
      metadata: {
        projectId: project._id,
        projectTitle: project.title
      }
    });

    res.json({
      success: true,
      message: 'Deliverable submitted successfully',
      data: { project }
    });
  } catch (error) {
    console.error('Error submitting project deliverable:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to submit deliverable'
    });
  }
});

// Release funds for project (clients only)
router.post('/:id/release-funds', protect, async (req, res) => {
  try {
    const result = await projectService.releaseFundsWithTransaction(
      req.params.id,
      req.user._id
    );

    const { project, creator, amount } = result;

    // Notify creator that funds are released
    await Notification.createNotification({
      recipient: creator._id,
      sender: req.user._id,
      type: 'payment_received',
      title: 'Payment Released',
      message: `Payment of ${amount} USDC for project "${project.title}" has been released to your wallet.`,
      link: `/wallet`,
      project: project._id,
      metadata: {
        projectId: project._id,
        projectTitle: project.title,
        amount
      }
    });

    res.json({
      success: true,
      message: 'Funds released successfully',
      data: { project }
    });
  } catch (error) {
    console.error('Error releasing project funds:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to release funds'
    });
  }
});

// Add message to project
router.post('/:id/messages', protect, async (req, res) => {
  try {
    const { message } = req.body;
    const project = await Project.findById(req.params.id);

    if (!project) {
      return res.status(404).json({
        success: false,
        message: 'Project not found'
      });
    }

    // Handle both populated and unpopulated IDs
    const clientId = project.clientId._id ? project.clientId._id.toString() : project.clientId.toString();
    const selectedCreatorId = project.selectedCreatorId?._id ? project.selectedCreatorId._id.toString() : project.selectedCreatorId?.toString();
    const isAuthorized =
      clientId === req.user._id.toString() ||
      selectedCreatorId === req.user._id.toString();

    if (!isAuthorized) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to message in this project'
      });
    }

    await project.addMessage(req.user._id, message);

    // Create notification for the other party
    const recipient = clientId === req.user._id.toString()
      ? (project.selectedCreatorId?._id || project.selectedCreatorId)
      : (project.clientId?._id || project.clientId);

    if (recipient) {
      await Notification.createNotification({
        recipient,
        sender: req.user._id,
        type: 'project_message',
        title: 'New Project Message',
        message: `${req.user.name} sent you a message regarding project "${project.title}"`,
        link: `/projects`,
        project: project._id
      });
    }

    res.json({
      success: true,
      message: 'Message sent successfully',
      data: { project }
    });
  } catch (error) {
    console.error('Error adding project message:', error);
    sendFailure(res, error, 'Failed to send message');
  }
});

module.exports = router;
