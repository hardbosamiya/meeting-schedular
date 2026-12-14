/**
 * Controlled email smoke test (never run by automated tests):
 *   npm run email:smoke -w @dv/backend -- you@example.com
 *
 * Uses the SMTP settings in backend/.env: verifies the login, then sends ONE test email to
 * the address you give. Nothing is written to the database. Secrets are never printed.
 * To test the deployed backend instead, use Admin → Email Logs → "Send test email".
 */
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const to = process.argv[2];
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
  console.error('Usage: npm run email:smoke -w @dv/backend -- recipient@example.com');
  process.exit(1);
}

const { emailConfigStatus, verifySmtp, buildTestEmail, describeFailure } = await import('../src/services/emailService.js');
const nodemailer = (await import('nodemailer')).default;
const { env } = await import('../src/config/env.js');
const { LOGO_CID, LOGO_JPEG_BASE64 } = await import('../src/templates/logoAsset.js');

const status = emailConfigStatus();
console.log('SMTP configuration:', status);
if (!status.configured) {
  console.error('SMTP is not fully configured. Set SMTP_USER, SMTP_APP_PASSWORD and EMAIL_FROM_ADDRESS in backend/.env.');
  process.exit(1);
}
const check = await verifySmtp();
console.log(check.ok ? 'SMTP login: OK' : `SMTP login failed: ${check.reason}`);
if (!check.ok) process.exit(1);

const e = env();
const mail = buildTestEmail(to, 'the email:smoke script');
const transport = nodemailer.createTransport({
  host: e.SMTP_HOST,
  port: e.SMTP_PORT,
  secure: e.SMTP_PORT === 465,
  requireTLS: e.SMTP_PORT !== 465,
  auth: { user: e.SMTP_USER!, pass: e.SMTP_APP_PASSWORD! },
  tls: { minVersion: 'TLSv1.2' },
});
try {
  const info = await transport.sendMail({
    from: { name: e.EMAIL_FROM_NAME, address: e.EMAIL_FROM_ADDRESS! },
    to,
    subject: mail.subject,
    html: mail.html.replace('<!--DV_NOTE-->', ''),
    text: mail.text.replace('{{DV_NOTE}}\n', ''),
    attachments: [{ filename: 'data-vidwan-logo.jpg', content: Buffer.from(LOGO_JPEG_BASE64, 'base64'), cid: LOGO_CID, contentDisposition: 'inline' }],
  });
  console.log(`Test email accepted by the SMTP server (message id ${info.messageId}). Check the inbox of ${to}.`);
} catch (err) {
  console.error('Sending failed:', describeFailure(err));
  process.exit(1);
}
