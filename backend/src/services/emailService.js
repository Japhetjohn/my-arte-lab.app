const emailConfig = require('../config/email');

/** Sends an email built with utils/emailTemplates. */
class EmailService {
  async sendCustomEmail({ to, subject, html, text }) {
    return emailConfig.sendEmail({ to, subject, html, text });
  }
}

module.exports = new EmailService();
