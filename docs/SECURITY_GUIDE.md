# Security guide

How the DATA VIDWAN recruitment system protects candidates, staff and recruitment data, and what operators must do.

## Identities and access

| Who | How they are identified | What they can reach |
|---|---|---|
| Candidate | 256-bit random link token (email fragment `#t=` → HttpOnly cookie `dv_cand`, path `/api`, SameSite=Strict, 30-day expiry). Only the SHA-256 hash is stored; tokens can be revoked (archiving revokes all). | Their own application and booking only. Never marks, feedback, decisions, interviewer identity or other candidates. |
| Interviewer | Email + password (Argon2id) → opaque session cookie `dv_staff` (HttpOnly, SameSite=Strict, Secure in production, 12 h). Hash-only storage; deactivation ends sessions immediately. | Only interviews assigned to them (object-level checks return 404 for anything else), their candidates' resumes, meeting links, evaluations. |
| Administrator | Same as interviewer, role `admin`. First admin created once by CLI and forced to change the password. | Everything under `/api/admin`. |

* No public registration for staff. Roles are enforced on the server for every route (`requireStaff`).
* Password rules: 12–128 characters with upper, lower and a digit. Changing/resetting a password signs out other sessions.
* Reset and account-setup links: single use, 1 h / 72 h, hash-only storage, previous links revoked.
* Login: generic "Invalid email or password." for every failure; an Argon2 verify runs even for unknown emails (no timing leak);
  rate limits 30 / 15 min per IP and 8 / 15 min per email address.

## Web protections
* **CSRF**: Origin allow-list plus double-submit token (`dv_csrf` cookie echoed in `X-CSRF-Token`) on every state-changing request.
* **CORS**: same-origin by design; only explicitly allowed origins get credentialed CORS responses.
* **Headers (API)**: Helmet with `default-src 'none'` CSP, `frame-ancestors 'none'`, HSTS (2 years), `nosniff`,
  `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, request IDs. Resumes are served with
  `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: private, no-store`.
* **Website**: `<meta name="referrer" content="no-referrer">`; booking tokens are removed from the address bar immediately.
  Production response headers for the website (CSP, HSTS, frame protection) are set in the frontend `vercel.json` (Phase 9).
* **Injection**: every input is parsed by Zod into typed values (unknown keys stripped); JSON bodies with `$` or dotted keys
  are rejected; search text is regex-escaped; Mongoose `strictQuery`. React escapes all output; admin-edited text
  (About, FAQ, legal pages) is rendered as plain text; email HTML escapes every value.
* **Redirects**: the staff `next` parameter only accepts paths inside the user's own area.
* **Meeting links**: `https://` only, no embedded credentials (blocks `javascript:` and similar).

## Files
* Resumes: PDF only — `.pdf` name, `application/pdf` type and `%PDF-` signature checked server-side; maximum 4 MB
  (raw upload, limited before buffering completes); filenames stripped of paths and control characters.
* Stored privately in MongoDB GridFS; no public URL exists. Access only through authorised staff routes.
* Abandoned uploads are deleted after one hour; data retention can delete resumes of old finished applications.

## Abuse limits (MongoDB-backed, shared by all serverless instances)
Uploads 15 / 10 min, applications 10 / 10 min, recovery 5 / 15 min per IP and 3 / h per identity, booking actions
(confirm 20 / 10 min, reschedule 10 / 10 min, general 120 / min), login, password reset, email test and export limits.
On Vercel the client IP is taken from `x-vercel-forwarded-for` (set by the platform).

> **Deployment note (to confirm in Phase 9):** if the website and the API are deployed as two Vercel projects joined by a
> rewrite, the API may see the rewrite proxy's address instead of the visitor's. All visitors would then share one
> rate-limit bucket. Deploying both as one Vercel project avoids this; Phase 9 verifies the chosen setup.

## Data integrity
Partial unique indexes (one active application per email and per phone; one active booking per application),
a unique interviewer/slot reservation, a collection validator keeping seats within 0–2, and multi-document
transactions with bounded retries. Idempotency keys make repeated booking requests safe.

## Privacy
* Candidate APIs and emails never include evaluations; there are no result, selection or rejection emails.
* Audit logs record who changed what, never passwords, tokens, marks or feedback text.
* Logs never contain passwords, tokens, cookies or resume data; sensitive keys are redacted and free text is scrubbed
  of email addresses, phone numbers and long tokens.
* Exports exclude secrets and neutralise spreadsheet formulas.
* Data retention (Admin → Website Settings) anonymises finished applications and deletes their resumes after a set period.
* The privacy policy and terms are editable templates; complete them before launch.

## Secrets (operators)
* Keep all secrets in Vercel environment variables or `backend/.env` (git-ignored). Never commit `.env`.
* `SESSION_SECRET`: at least 32 random characters. `SMTP_APP_PASSWORD`: a Gmail App Password, never the account password.
* Remove `ADMIN_INITIAL_PASSWORD` after the first administrator is created.
* Rotate: Gmail App Password (Google account → App passwords), MongoDB user password (Atlas → Database Access).
* Restrict Atlas network access as tightly as Vercel allows (see the deployment guide).

## Reporting a problem
Use Admin → Audit Logs to see who did what. To lock someone out immediately, deactivate the account (sessions end at once)
or send a password reset. Candidate links for an application are revoked by archiving it.
