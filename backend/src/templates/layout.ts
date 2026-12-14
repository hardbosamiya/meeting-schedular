import { env } from '../config/env.js';
import { LOGO_CID } from './logoAsset.js';

/** Escape text for safe inclusion in HTML email bodies. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface DetailRow {
  label: string;
  value: string;
  /** Render the value as a link to this URL (HTML) / print the URL (plain text). */
  href?: string;
}

export interface EmailContent {
  /** Short line shown in inbox previews. */
  preheader: string;
  heading: string;
  /** Plain-text paragraphs (escaped when rendered). */
  paragraphs: string[];
  details?: DetailRow[];
  action?: { label: string; url: string };
  /** Plain-text note below the button. */
  footnote?: string;
}

/** Placeholders where an administrator's optional note is inserted when the email is sent. */
export const EMAIL_NOTE_HTML_MARKER = '<!--DV_NOTE-->';
export const EMAIL_NOTE_TEXT_MARKER = '{{DV_NOTE}}';

const NAVY = '#0c1766';
const GREEN = '#47be8a';

/**
 * Branded, mobile-friendly HTML email built from table layout and inline styles
 * (what email clients support), plus a plain-text alternative.
 */
export function renderEmail(content: EmailContent): { html: string; text: string } {
  const e = env();
  // The logo travels inside the email (inline attachment), so it shows even when remote images are blocked.
  const logoUrl = `cid:${LOGO_CID}`;

  const paragraphs = content.paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(p)}</p>`)
    .join('');

  const details = content.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;border:1px solid #e2e8f0;border-radius:8px;border-collapse:separate;">
        ${content.details
          .map(
            (d, i) => `<tr>
              <td style="padding:10px 14px;font-size:13px;color:#64748b;width:38%;vertical-align:top;${i ? 'border-top:1px solid #e2e8f0;' : ''}">${escapeHtml(d.label)}</td>
              <td style="padding:10px 14px;font-size:14px;color:#0f172a;font-weight:600;vertical-align:top;word-break:break-word;${i ? 'border-top:1px solid #e2e8f0;' : ''}">${
                d.href ? `<a href="${escapeHtml(d.href)}" style="color:${NAVY};">${escapeHtml(d.value)}</a>` : escapeHtml(d.value)
              }</td>
            </tr>`,
          )
          .join('')}
      </table>`
    : '';

  const action = content.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:8px;background:${NAVY};">
         <a href="${escapeHtml(content.action.url)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(content.action.label)}</a>
       </td></tr></table>
       <p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#64748b;">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all;color:${NAVY};">${escapeHtml(content.action.url)}</span></p>`
    : '';

  const footnote = content.footnote
    ? `<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#64748b;">${escapeHtml(content.footnote)}</p>`
    : '';

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(content.heading)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(content.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;">
    <tr><td style="padding:20px 28px;border-bottom:3px solid ${GREEN};"><img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(e.COMPANY_NAME)}" width="140" style="display:block;height:auto;border:0;"></td></tr>
    <tr><td style="padding:28px;">
      <h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;color:${NAVY};">${escapeHtml(content.heading)}</h1>
      ${paragraphs}${EMAIL_NOTE_HTML_MARKER}${details}${action}${footnote}
    </td></tr>
    <tr><td style="padding:18px 28px;background:#f8fafc;font-size:12px;line-height:1.5;color:#94a3b8;">
      This is an automated message from ${escapeHtml(e.COMPANY_NAME)}. Applying and booking an interview are free of charge.
    </td></tr>
  </table>
</td></tr></table></body></html>`;

  const textParts = [content.heading, '', ...content.paragraphs.flatMap((p) => [p, '']), EMAIL_NOTE_TEXT_MARKER];
  if (content.details?.length) {
    textParts.push(...content.details.map((d) => (d.href && d.href !== d.value ? `${d.label}: ${d.value} (${d.href})` : `${d.label}: ${d.value}`)), '');
  }
  if (content.action) textParts.push(`${content.action.label}: ${content.action.url}`, '');
  if (content.footnote) textParts.push(content.footnote, '');
  textParts.push(`— ${e.COMPANY_NAME}`);

  return { html, text: textParts.join('\n') };
}
