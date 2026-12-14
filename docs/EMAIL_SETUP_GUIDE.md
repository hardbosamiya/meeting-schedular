# Email setup guide (Gmail SMTP)

The system sends email through Gmail using Nodemailer over TLS. It needs a **Gmail App Password**:
a separate 16-character password that only allows sending mail. Your normal Gmail password is never used
and must never be put in any setting.

## 1. Choose the sending account
Use a dedicated mailbox if possible (for example `careers.datavidwan@gmail.com` or a Google Workspace
address). Limits: about **500 emails/day** for a personal Gmail account, about **2,000/day** for Google
Workspace. At up to 80 interviews a week the system sends roughly 3–5 emails per candidate, well inside these limits.

## 2. Turn on 2-Step Verification
1. Sign in to that Google account and open <https://myaccount.google.com/security>.
2. Under **How you sign in to Google**, open **2-Step Verification** and switch it on.
   App Passwords are only available when 2-Step Verification is on.
   (Workspace accounts: an administrator may need to allow it in the Admin console.)

## 3. Create an App Password
1. Open <https://myaccount.google.com/apppasswords> (search "App passwords" in the account settings if the link
   does not open).
2. Enter a name such as `DATA VIDWAN recruitment` and click **Create**.
3. Copy the 16-character password shown. Google shows it only once. Spaces in it are fine.

If you ever think it leaked, delete it on the same page and create a new one, then update the setting below.

## 4. Configure the backend
Local development: `backend/.env`. Production: Vercel → backend project → Settings → Environment Variables.

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=careers.datavidwan@gmail.com
SMTP_APP_PASSWORD=abcd efgh ijkl mnop
EMAIL_FROM_NAME=DATA VIDWAN
EMAIL_FROM_ADDRESS=careers.datavidwan@gmail.com
```

* `EMAIL_FROM_ADDRESS` should be the same Gmail address (Gmail rewrites other "from" addresses unless they are
  added as verified "Send mail as" aliases).
* Port 465 uses TLS from the first byte; port 587 (STARTTLS) also works and TLS is then required.
* Replies from candidates go to the **Company email** set in Admin → Website Settings, if one is set.
* After changing variables on Vercel, redeploy the backend.

## 5. Test it — controlled smoke tests
Automated tests never send real email (they use a mock transport). Use one of these:

**Local:**
```powershell
npm run email:smoke -w @dv/backend -- your.name@example.com
```
It checks the Gmail login, then sends one test email to the address given. Nothing is written to the database
and no secret is printed.

**Deployed (recommended — proves the production server can reach Gmail):**
Admin panel → **Email Logs** → **Email delivery**:
1. **Check connection**: logs in to Gmail without sending anything.
2. **Send test email to me**: sends one email to your administrator address and records it in the log.

## What is sent, and when
| Email | Sent when |
|---|---|
| Application acknowledgment (with secure booking link) | A candidate submits an application |
| Interview booking confirmation | A booking is confirmed |
| Online meeting link | An interviewer adds or changes the meeting link |
| Rescheduling confirmation | The candidate or an administrator reschedules |
| Cancellation | An administrator cancels (with a booking link if rebooking is allowed) |
| Secure link recovery | A candidate asks for a new link, or applies again with the same details |
| Interviewer account setup / password reset | An administrator adds an interviewer, or a staff member resets a password |

Never sent: interview reminders, results, selection or rejection emails, WhatsApp messages.
Administrators can add an optional extra paragraph to each candidate email under **Website Settings → Email templates**.

To see every template with sample data: `npm run email:preview -w @dv/backend`, then open
`docs/email-previews/index.html`.

## Reliability
* Every email is recorded in **Email Logs** before sending, then marked **Sent** or **Failed** with a reason.
* A failed email never undoes the action that caused it (an application or booking is kept).
* Temporary problems (network errors, Gmail 4xx replies) are retried once immediately.
* **Every day at 9:00 AM IST** a private Vercel scheduled function (`daily-maintenance`) resends failed
  emails from the last 7 days (up to 6 attempts each, 40 per run). It stops early if Gmail's daily limit is reached,
  and also removes resumes that were uploaded but never submitted. Administrators can run the same job with
  **Retry all failed now**, or retry one email with **Retry**.
* Retried emails are rebuilt from the current booking and carry a fresh secure link.
* The logo is embedded in each email, so it shows even when the email app blocks remote images.

## Troubleshooting
| Failure reason in Email Logs | What to do |
|---|---|
| SMTP authentication failed | Check `SMTP_USER`; create a new App Password; make sure 2-Step Verification is on. |
| Gmail daily sending limit reached | Wait; failed emails are retried the next morning. Consider Google Workspace for higher limits. |
| Could not reach the SMTP server | Usually temporary. If it persists on Vercel, check `SMTP_HOST`/`SMTP_PORT`; try port 587. |
| The recipient address was rejected | The candidate's email address is wrong; correct it in Applications → Edit, then Retry. |
| SMTP is not configured | One of `SMTP_USER`, `SMTP_APP_PASSWORD`, `EMAIL_FROM_ADDRESS` is missing. |

If Gmail SMTP turns out to be unreliable from Vercel in production, this will be reported rather than silently
switching providers; alternatives (for example a transactional email service) would need your approval.
