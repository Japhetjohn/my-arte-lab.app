/**
 * Support tickets for signed-in users. Mounted at /api/support.
 * A user only ever sees their own tickets, and never the team's internal notes.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect } = require('../middleware/auth');
const { catchAsync } = require('../utils/errorHandler');
const SupportTicket = require('../models/SupportTicket');
const support = require('../services/supportService');

const router = express.Router();
router.use(protect);

const MAX_ACTIVE_TICKETS = 5;
const ACTIVE = ['open', 'in_progress', 'awaiting_user'];

const createLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 6,
  keyGenerator: (req) => String(req.user?._id || req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ success: false, error: 'Too many tickets opened. Try again in an hour.' })
});
const replyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => String(req.user?._id || req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ success: false, error: 'Too many messages. Wait a few minutes.' })
});

const bad = (res, error, code = 400) => res.status(code).json({ success: false, error });
const findOwn = (req) => SupportTicket.findOne({ ticketId: String(req.params.ticketId || '').toUpperCase(), user: req.user._id });

router.get('/tickets', catchAsync(async (req, res) => {
  const tickets = await SupportTicket.find({ user: req.user._id }).sort({ lastMessageAt: -1 }).limit(100);
  res.json({
    success: true,
    data: {
      tickets: tickets.map((t) => {
        const json = t.toUserJSON();
        const last = json.messages[json.messages.length - 1];
        delete json.messages;
        return { ...json, preview: last ? last.body.slice(0, 140) : '', lastAuthor: last?.author || 'user' };
      }),
      unread: tickets.filter((t) => t.userUnread).length
    }
  });
}));

router.post('/tickets', createLimiter, catchAsync(async (req, res) => {
  const subject = support.clean(req.body.subject, 120).replace(/\s+/g, ' ');
  const description = support.clean(req.body.description, 5000);
  const reference = support.clean(req.body.reference, 60);
  const category = String(req.body.category || '');
  if (!SupportTicket.CATEGORIES.includes(category)) return bad(res, 'Choose a topic.');
  if (subject.length < 5) return bad(res, 'Add a short subject (at least 5 characters).');
  if (description.length < 20) return bad(res, 'Describe the issue in a few sentences (at least 20 characters).');

  const active = await SupportTicket.countDocuments({ user: req.user._id, status: { $in: ACTIVE } });
  if (active >= MAX_ACTIVE_TICKETS) return bad(res, `You already have ${MAX_ACTIVE_TICKETS} open tickets. Reply on one of them or wait for it to be resolved.`, 409);

  const ticket = await SupportTicket.create({
    user: req.user._id,
    subject,
    category,
    reference: reference || undefined,
    priority: category === 'payments' || category === 'wallet' || category === 'safety' ? 'high' : 'normal',
    messages: [{ author: 'user', body: description }],
    supportUnread: true,
    lastMessageAt: new Date()
  });
  support.emailUser('created', ticket, req.user);
  res.status(201).json({ success: true, data: { ticket: ticket.toUserJSON() } });
}));

router.get('/tickets/:ticketId', catchAsync(async (req, res) => {
  const ticket = await findOwn(req);
  if (!ticket) return bad(res, 'Ticket not found.', 404);
  if (ticket.userUnread) {
    ticket.userUnread = false;
    await ticket.save();
  }
  res.json({ success: true, data: { ticket: ticket.toUserJSON() } });
}));

router.post('/tickets/:ticketId/messages', replyLimiter, catchAsync(async (req, res) => {
  const body = support.clean(req.body.body, 5000);
  if (!body) return bad(res, 'Write a message.');
  const ticket = await findOwn(req);
  if (!ticket) return bad(res, 'Ticket not found.', 404);
  if (ticket.status === 'closed') return bad(res, 'This ticket is closed. Open a new ticket if you still need help.', 409);
  const reopened = ticket.status === 'resolved';
  ticket.messages.push({ author: 'user', body });
  if (reopened) ticket.messages.push({ author: 'system', body: 'Ticket reopened' });
  ticket.status = 'open';
  ticket.resolvedAt = undefined;
  ticket.supportUnread = true;
  ticket.userUnread = false;
  ticket.lastMessageAt = new Date();
  await ticket.save();
  res.json({ success: true, data: { ticket: ticket.toUserJSON() } });
}));

router.post('/tickets/:ticketId/close', catchAsync(async (req, res) => {
  const ticket = await findOwn(req);
  if (!ticket) return bad(res, 'Ticket not found.', 404);
  if (ticket.status !== 'closed') {
    ticket.status = 'closed';
    ticket.closedAt = new Date();
    ticket.messages.push({ author: 'system', body: 'Closed by you' });
    await ticket.save();
  }
  res.json({ success: true, data: { ticket: ticket.toUserJSON() } });
}));

router.post('/tickets/:ticketId/feedback', catchAsync(async (req, res) => {
  const rating = Number(req.body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return bad(res, 'Choose a rating from 1 to 5.');
  const ticket = await findOwn(req);
  if (!ticket) return bad(res, 'Ticket not found.', 404);
  if (!['resolved', 'closed'].includes(ticket.status)) return bad(res, 'You can rate a ticket once it is resolved.', 409);
  if (ticket.feedback?.rating) return bad(res, 'You already rated this ticket.', 409);
  ticket.feedback = { rating, comment: support.clean(req.body.comment, 1000), at: new Date() };
  await ticket.save();
  res.json({ success: true, data: { ticket: ticket.toUserJSON() } });
}));

module.exports = router;
