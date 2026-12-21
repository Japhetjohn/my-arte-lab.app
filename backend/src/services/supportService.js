/**
 * Support tickets: what happens around a ticket (emails to the user, in-app notifications).
 * Emails and notifications never block or fail the request that caused them.
 */
const emailService = require('./emailService');
const emailTemplates = require('../utils/emailTemplates');
const notificationService = require('./notificationService');

const STATUS_LABELS = {
  open: 'Open',
  in_progress: 'In progress',
  awaiting_user: 'Awaiting your reply',
  resolved: 'Resolved',
  closed: 'Closed'
};

const SUBJECTS = {
  created: (t) => `We received your ticket [${t.ticketId}]`,
  reply: (t) => `Re: ${t.subject} [${t.ticketId}]`,
  resolved: (t) => `Resolved: ${t.subject} [${t.ticketId}]`
};

function clean(text, max) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim().slice(0, max);
}

async function emailUser(kind, ticket, user, body = '') {
  if (!user?.email) return { skipped: true };
  try {
    const view = { ticketId: ticket.ticketId, subject: ticket.subject, statusLabel: STATUS_LABELS[ticket.status] || ticket.status };
    const html = emailTemplates.supportTicket({ kind, firstName: user.firstName, ticket: view, body });
    return await emailService.sendCustomEmail({ to: user.email, subject: SUBJECTS[kind](ticket), html });
  } catch (err) {
    console.error(`[Support] email (${kind}) for ${ticket.ticketId} failed:`, err.message);
    return { error: err.message };
  }
}

async function notifyUser(ticket, title, message) {
  return notificationService.createNotification({
    user: ticket.user?._id || ticket.user,
    type: 'support_reply',
    title,
    message: message.length > 140 ? `${message.slice(0, 137)}...` : message,
    link: `/support/${ticket.ticketId}`,
    relatedId: ticket._id,
    relatedModel: 'SupportTicket'
  });
}

module.exports = { STATUS_LABELS, clean, emailUser, notifyUser };
