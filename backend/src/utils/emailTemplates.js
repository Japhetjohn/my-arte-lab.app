/**
 * MyArteLab emails: plain and short, like the app.
 * White page, one column, system font, square corners, no logo or pictures, one purple button at most.
 * Every value from a user is escaped.
 */

const APP_URL = (process.env.FRONTEND_URL || 'https://app.myartelab.com').replace(/\/+$/, '');
const PURPLE = '#9747FF';
const INK = '#111827';
const MUTED = '#6b7280';
const LINE = '#e5e7eb';
const FONT = "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const url = (path) => (/^https?:/.test(path) ? path : `${APP_URL}${path.startsWith('/') ? '' : '/'}${path}`);
const money = (amount, currency = 'USDC') => `${Number(amount || 0).toLocaleString('en-US', { maximumFractionDigits: 6 })} ${currency || 'USDC'}`;
const hi = (name) => `Hi ${escapeHtml(String(name || '').trim().split(' ')[0] || 'there')},`;

/**
 * The one layout.
 * lines: paragraphs (already-safe HTML; escape values before passing them in)
 * code: a one-time code shown large
 * rows: [label, value] pairs (values are escaped here)
 * quote: a message from someone (escaped, line breaks kept)
 * button: { text, href }
 * note: small grey line under everything
 */
function layout({ preheader = '', heading, lines = [], code, rows, quote, button, note }) {
  const p = (html, extra = '') => `<p style="margin:0 0 16px;${extra}">${html}</p>`;
  const rowsHtml = rows && rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:8px 0 24px;border-top:1px solid ${LINE};">
        ${rows.map(([k, v]) => `<tr>
          <td style="padding:10px 0;border-bottom:1px solid ${LINE};color:${MUTED};font-size:14px;width:40%;vertical-align:top;">${escapeHtml(k)}</td>
          <td style="padding:10px 0;border-bottom:1px solid ${LINE};color:${INK};font-size:14px;text-align:right;vertical-align:top;">${escapeHtml(v)}</td>
        </tr>`).join('')}
      </table>`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#ffffff;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;">
<tr><td align="center" style="padding:40px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="font-family:${FONT};font-size:16px;line-height:1.6;color:${INK};text-align:left;">
${p(escapeHtml(heading), 'font-size:22px;line-height:1.3;font-weight:700;margin-bottom:24px;')}
${lines.map((l) => p(l)).join('\n')}
${code ? p(escapeHtml(code), `font-size:32px;line-height:1.2;font-weight:700;letter-spacing:8px;margin:8px 0 24px;font-family:${FONT};`) : ''}
${quote ? `<div style="margin:8px 0 24px;padding:2px 0 2px 14px;border-left:2px solid ${PURPLE};white-space:pre-wrap;">${escapeHtml(quote)}</div>` : ''}
${rowsHtml}
${button ? `<p style="margin:8px 0 24px;"><a href="${escapeHtml(url(button.href))}" style="display:inline-block;background:${PURPLE};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;">${escapeHtml(button.text)}</a></p>` : ''}
${note ? p(note, `font-size:13px;color:${MUTED};`) : ''}
<p style="margin:32px 0 0;padding-top:16px;border-top:1px solid ${LINE};font-size:13px;color:${MUTED};">MyArteLab · <a href="${APP_URL}" style="color:${MUTED};">app.myartelab.com</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

const IGNORE = "If this wasn't you, you can ignore this email.";

const emailTemplates = {
  layout,

  // ---- Account ----

  welcome: (firstName, code) => layout({
    preheader: `Your code is ${code}`,
    heading: 'Confirm your email',
    lines: [hi(firstName), 'Welcome to MyArteLab. Enter this code to confirm your email:'],
    code,
    note: `The code expires in 30 minutes. ${IGNORE}`
  }),

  verificationCode: (firstName, code) => layout({
    preheader: `Your code is ${code}`,
    heading: 'Your code',
    lines: [hi(firstName), 'Enter this code to confirm your email:'],
    code,
    note: `The code expires in 30 minutes. ${IGNORE}`
  }),

  passwordReset: (nameOrUrl, code, resetUrl) => {
    const isUrl = !code && typeof nameOrUrl === 'string' && nameOrUrl.startsWith('http');
    const name = isUrl ? '' : nameOrUrl;
    const link = isUrl ? nameOrUrl : resetUrl;
    return layout({
      preheader: code ? `Your reset code is ${code}` : 'Reset your password',
      heading: 'Reset your password',
      lines: [hi(name), code ? 'Use this code to set a new password:' : 'Use the button to set a new password.'],
      code: code || undefined,
      button: link ? { text: 'Reset password', href: link } : undefined,
      note: `This expires in 30 minutes. If you didn't ask for this, your password stays the same.`
    });
  },

  emailVerified: (firstName) => layout({
    preheader: 'Your email is confirmed.',
    heading: 'Email confirmed',
    lines: [hi(firstName), 'Your email is confirmed. You can now book, get booked and get paid on MyArteLab.'],
    button: { text: 'Open MyArteLab', href: '/home' }
  }),

  // ---- Bookings ----

  bookingRequest: ({ creatorName, clientName, title, amount, currency, earnings, bookingId }) => layout({
    preheader: `${clientName} sent you a booking request.`,
    heading: 'New booking request',
    lines: [hi(creatorName), `${escapeHtml(clientName)} wants to book you.`],
    rows: [['Service', title], ['Price', money(amount, currency)], ['You get', money(earnings, currency)]],
    button: { text: 'View request', href: bookingId ? `/bookings/${bookingId}` : '/bookings' }
  }),

  bookingAccepted: ({ clientName, creatorName, title, amount, currency, bookingId }) => layout({
    preheader: `${creatorName} accepted your booking. Pay to start.`,
    heading: 'Booking accepted',
    lines: [hi(clientName), `${escapeHtml(creatorName)} accepted your booking. Pay to start the work. Your payment is held until you approve the work.`],
    rows: [['Service', title], ['Price', money(amount, currency)]],
    button: { text: 'Pay now', href: bookingId ? `/bookings/${bookingId}` : '/bookings' }
  }),

  bookingDeclined: ({ clientName, creatorName, title, reason }) => layout({
    preheader: `${creatorName} can't take this booking.`,
    heading: 'Booking declined',
    lines: [hi(clientName), `${escapeHtml(creatorName)} can't take your booking for “${escapeHtml(title)}”.`],
    quote: reason || undefined,
    button: { text: 'Find another creator', href: '/creators' }
  }),

  counterOffer: ({ clientName, creatorName, title, yourAmount, newAmount, currency, bookingId }) => layout({
    preheader: `${creatorName} suggested a new price.`,
    heading: 'New price suggested',
    lines: [hi(clientName), `${escapeHtml(creatorName)} suggested a new price for “${escapeHtml(title)}”.`],
    rows: [['Your price', money(yourAmount, currency)], ['Their price', money(newAmount, currency)]],
    button: { text: 'Review', href: bookingId ? `/bookings/${bookingId}` : '/bookings' }
  }),

  workSubmitted: ({ clientName, creatorName, title, bookingId }) => layout({
    preheader: `${creatorName} delivered your work.`,
    heading: 'Work delivered',
    lines: [hi(clientName), `${escapeHtml(creatorName)} delivered the work for “${escapeHtml(title)}”. Check it, then approve to release the payment or ask for changes.`],
    button: { text: 'Review work', href: bookingId ? `/bookings/${bookingId}` : '/bookings' }
  }),

  paymentReleased: ({ creatorName, title, received, fee, currency }) => layout({
    preheader: `You got ${money(received, currency)}.`,
    heading: 'You got paid',
    lines: [hi(creatorName), `The payment for “${escapeHtml(title)}” is in your wallet.`],
    rows: [['You received', money(received, currency)], ['MyArteLab fee', money(fee, currency)]],
    button: { text: 'Open wallet', href: '/wallet' }
  }),

  bookingRefunded: ({ clientName, title, amount, currency, reason }) => layout({
    preheader: `${money(amount, currency)} is back in your wallet.`,
    heading: 'Refund sent',
    lines: [hi(clientName), `Your payment for “${escapeHtml(title)}” is back in your wallet.`],
    rows: [['Refund', money(amount, currency)], ...(reason ? [['Reason', reason]] : [])],
    button: { text: 'Open wallet', href: '/wallet' }
  }),

  reviewReceived: ({ creatorName, clientName, rating, comment, bookingId }) => layout({
    preheader: `${clientName} rated you ${rating} out of 5.`,
    heading: 'New review',
    lines: [hi(creatorName), `${escapeHtml(clientName)} rated you ${escapeHtml(rating)} out of 5.`],
    quote: comment || undefined,
    button: { text: 'View booking', href: bookingId ? `/bookings/${bookingId}` : '/bookings' }
  }),

  // ---- Verified badge ----

  /** The badge is on now. months: number, or null for a permanent team badge. */
  badgeGranted: ({ firstName, months, until, profileUrl }) => {
    const length = months ? `${months} month${months === 1 ? '' : 's'}` : null;
    return layout({
      preheader: length ? `You've been gifted a verified badge for ${length}.` : "You've been given a permanent verified badge.",
      heading: length ? "Congratulations, you've been gifted a verified badge" : 'You have a permanent verified badge',
      lines: [
        hi(firstName),
        length
          ? `MyArteLab gifted you the verified badge for ${length}. It's on now and shows next to your name across the app.`
          : "As part of the MyArteLab team, your verified badge is on for good. It shows next to your name across the app.",
      ],
      rows: length ? [['Length', length], ['Badge on until', until]] : [['Length', 'Permanent']],
      button: { text: 'See your profile', href: profileUrl || '/settings' },
      note: length ? 'No payment needed. When it ends you can keep it by subscribing in the app.' : undefined
    });
  },

  /** Given for a later month: tells the user when it starts. */
  badgeScheduled: ({ firstName, months, startsOn, until }) => {
    const length = `${months} month${months === 1 ? '' : 's'}`;
    return layout({
      preheader: `You've been gifted a verified badge from ${startsOn}.`,
      heading: "Congratulations, you've been gifted a verified badge",
      lines: [hi(firstName), `MyArteLab gifted you the verified badge for ${length}. It switches on by itself on ${escapeHtml(startsOn)}. We'll email you when it's on.`],
      rows: [['Length', length], ['Starts', startsOn], ['Ends', until]]
    });
  },

  badgeCancelled: ({ firstName, restoredUntil }) => layout({
    preheader: 'Your gifted verified badge has been cancelled.',
    heading: 'Your gifted badge was cancelled',
    lines: [
      hi(firstName),
      restoredUntil
        ? `Your gifted verified badge has been cancelled. Your paid badge stays on until ${escapeHtml(restoredUntil)}.`
        : 'Your gifted verified badge has been cancelled, so the badge no longer shows on your profile.',
      'If you think this is a mistake, open a ticket in Support.'
    ],
    button: { text: 'Open Support', href: '/support' }
  }),

  /** Auto-renew took the plan price. */
  badgeRenewed: ({ firstName, amount, plan, nextRenewal }) => layout({
    preheader: `Your verified badge renewed. Next renewal ${nextRenewal}.`,
    heading: 'Your verified badge renewed',
    lines: [hi(firstName), 'Your verified badge renewed. Thanks for staying verified.'],
    rows: [['Plan', plan || '1 month'], ['Paid', money(amount)], ['Next renewal', nextRenewal]],
    button: { text: 'Manage badge', href: '/settings' },
    note: 'You can turn off auto-renew any time in Settings.'
  }),

  /** Due date passed and the wallet couldn't cover it: the badge stays for 2 more days. */
  badgeRenewalFailed: ({ firstName, amount, plan, keepUntil }) => layout({
    preheader: `Add ${money(amount)} by ${keepUntil} to keep your verified badge.`,
    heading: "Your badge payment didn't go through",
    lines: [hi(firstName), `We couldn't take ${escapeHtml(money(amount))} for your verified badge because your wallet doesn't have enough. Your badge stays on until ${escapeHtml(keepUntil)}. Add funds before then and we'll renew it automatically.`],
    rows: [['Plan', plan || '1 month'], ['Amount', money(amount)], ['Keep it by', keepUntil]],
    button: { text: 'Add funds', href: '/wallet' }
  }),

  /** Last day of the grace period. */
  badgeRenewalReminder: ({ firstName, amount, plan, keepUntil }) => layout({
    preheader: `Your verified badge comes off on ${keepUntil}.`,
    heading: 'Last day to keep your verified badge',
    lines: [hi(firstName), `Your badge payment still hasn't gone through. Add ${escapeHtml(money(amount))} to your wallet before ${escapeHtml(keepUntil)} or the badge comes off.`],
    rows: [['Plan', plan || '1 month'], ['Amount', money(amount)]],
    button: { text: 'Add funds', href: '/wallet' }
  }),

  /** The badge ended (auto-renew off, a gift that ran out, or the payment never came in). */
  badgeEnded: ({ firstName, resubscribeUrl }) => layout({
    preheader: 'Your verified badge has ended. Resubscribe to get it back.',
    heading: 'Your verified badge has ended',
    lines: [hi(firstName), 'Your verified badge is no longer showing on your profile. Resubscribe to get it back.'],
    rows: [['1 month', '1 USDC'], ['6 months', '5 USDC'], ['1 year', '10 USDC']],
    button: { text: 'Resubscribe', href: resubscribeUrl || '/settings' }
  }),

  // ---- Support ----

  /** kind: 'created' | 'reply' | 'resolved' */
  supportTicket: ({ kind, firstName, ticket, body }) => {
    const link = `/support/${encodeURIComponent(ticket.ticketId)}`;
    const rows = [['Ticket', ticket.ticketId], ['Subject', ticket.subject], ['Status', ticket.statusLabel]];
    if (kind === 'reply') {
      return layout({
        preheader: `Support replied to ${ticket.ticketId}.`,
        heading: 'Support replied',
        lines: [hi(firstName), 'We replied to your ticket:'],
        quote: body,
        rows,
        button: { text: 'Reply', href: link }
      });
    }
    if (kind === 'resolved') {
      return layout({
        preheader: `${ticket.ticketId} is resolved.`,
        heading: 'Ticket resolved',
        lines: [hi(firstName), 'We marked your ticket as resolved. If something is still wrong, reply on the ticket and it opens again.'],
        quote: body || undefined,
        rows,
        button: { text: 'Rate our help', href: link }
      });
    }
    return layout({
      preheader: `We got your ticket ${ticket.ticketId}.`,
      heading: 'We got your ticket',
      lines: [hi(firstName), 'Thanks for reaching out. We’ll reply on the ticket and by email.'],
      rows,
      button: { text: 'View ticket', href: link },
      note: 'We will never ask for your password or codes.'
    });
  }
};

module.exports = emailTemplates;
