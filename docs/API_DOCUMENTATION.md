# API documentation

Base path: `/api` (same origin as the website; proxied by Vite in development and by a Vercel rewrite in production).
All request and response bodies are JSON unless stated otherwise. This document grows with each phase.

## Conventions

* **CSRF**: every `POST/PUT/PATCH/DELETE` needs the `X-CSRF-Token` header equal to the `dv_csrf` cookie.
  Get both from `GET /api/csrf`. The frontend API client (`frontend/src/services/api.ts`) does this automatically
  and retries once if the token has expired.
* **Errors** always use this envelope:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Please correct the highlighted fields.", "fields": { "email": "Please enter a valid email address" }, "requestId": "…" } }
```

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Input failed validation; `fields` maps field → message |
| 400 | `BAD_REQUEST` | Malformed request (bad JSON, operator keys, empty upload) |
| 403 | `CSRF_FAILED` | Missing/invalid CSRF token or foreign Origin |
| 404 | `NOT_FOUND` | Unknown route or record |
| 409 | `DUPLICATE_APPLICATION` | An active application already uses this email or phone |
| 409 | `CONFLICT` | Concurrent or already-used request |
| 413 | `PAYLOAD_TOO_LARGE` | Body too large (resume > 4 MB, JSON > 100 kB) |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Not a PDF (MIME type, extension or file signature) |
| 422 | `NO_COMMON_INTERVIEWER` | No single interviewer can cover all selected domains |
| 429 | `RATE_LIMITED` | Too many requests; see `Retry-After` header |
| 503 | `SERVICE_UNAVAILABLE` | Database unreachable |
| 500 | `INTERNAL_ERROR` | Unexpected error (details are logged server-side only) |

## Public endpoints (no authentication)

### `GET /api/health`
`200 { "status": "ok", "database": "ok", "latencyMs": 3 }`

### `GET /api/csrf`
Sets the `dv_csrf` cookie. `200 { "csrfToken": "…" }`

### `GET /api/public/domains`
The active internship domains. `200 { "items": [{ "slug": "ai-ml", "name": "AI/ML", "description": "…", "icon": "BrainCircuit" }] }`

### `GET /api/public/fields`
The "AI in my field" options. `200 { "items": [{ "slug": "civil", "name": "Civil" }, …, { "slug": "other", "name": "Other" }] }`

### `GET /api/public/settings`
```json
{ "companyName": "DATA VIDWAN", "companyEmail": null, "companyPhone": null,
  "officeAddress": "Shop no. 15, …", "officeMapUrl": "https://www.google.com/maps/…",
  "offlineInterviewsEnabled": true,
  "about": { "heading": "…", "body": "…", "isPlaceholder": true },
  "faqs": [{ "question": "…", "answer": "…" }] }
```
`offlineInterviewsEnabled` is false while no office address is configured.

### `GET /api/public/legal/privacy` · `GET /api/public/legal/terms`
`200 { "content": "…" }` (plain text / Markdown, rendered as text).

## Applications

Submitting is two requests so that a 4 MB resume fits inside Vercel's 4.5 MB request limit without multipart/Base64 overhead.

### `POST /api/uploads/resume`
* Body: the raw PDF bytes. Headers: `Content-Type: application/pdf`, `X-Upload-Filename: <URI-encoded name>`.
* Checks: `.pdf` name, PDF MIME type, `%PDF-` signature, size ≤ 4,194,304 bytes. Stored privately in GridFS.
* Rate limit: 15 per 10 minutes per IP.
* `201 { "uploadId": "…", "uploadToken": "…", "filename": "My Resume.pdf", "size": 183422 }`
* Errors: 413, 415, 400. Unclaimed uploads are deleted after one hour.

### `POST /api/applications`
Internship domain:
```json
{ "applicationType": "internship_domain", "domainSlugs": ["ai-ml", "full-stack-development"],
  "fullName": "Asha Kumar", "email": "asha@example.com", "phone": "+919876543210",
  "additionalInformation": "optional", "resumeUploadId": "…", "resumeUploadToken": "…" }
```
AI in my field: `"applicationType": "ai_in_my_field", "fieldSlugs": ["civil", "other"], "customField": "Agriculture"` (required when `other` is selected).

* Every slug must be an active database value. Phone numbers without a country code are treated as +91 and stored as E.164.
* `201` (or `200` when the same upload is re-submitted — idempotent replay):
```json
{ "application": { "applicationId": "DV-7KQ4M9XP", "fullName": "Asha Kumar", "applicationType": "internship_domain",
    "selections": [{ "slug": "ai-ml", "name": "AI/ML" }, { "slug": "full-stack-development", "name": "Full Stack Development" }],
    "customField": null },
  "acknowledgmentEmail": "sent" }
```
* Also sets the `dv_cand` cookie (HttpOnly, SameSite=Strict, path `/api`): the candidate's booking access, used by the booking endpoints (Phase 4).
* Sends the acknowledgment email with a secure booking link `…/booking#t=<token>`. If the email fails, the application is kept and `acknowledgmentEmail` is `"failed"`.
* Errors: `400 VALIDATION_ERROR` (with `fields`), `409 DUPLICATE_APPLICATION`, `422 NO_COMMON_INTERVIEWER`.
* Rate limit: 10 per 10 minutes per IP.

### `POST /api/applications/recover`
`{ "email": "asha@example.com" }` or `{ "phone": "+919876543210" }` (either or both).
Always `200 { "message": "If an active application matches these details, we have sent a secure link to its registered email address." }`.
The link is sent only to the email registered on the matching application. Rate limits: 5 per 15 minutes per IP, 3 per hour per email/phone.

## Candidate booking (Phase 4)

Candidates have no account. Every route below except `/booking/session` requires the HttpOnly `dv_cand`
cookie (set when applying, or by exchanging an emailed link). Without a valid, unexpired, unrevoked
token the API answers `401 UNAUTHENTICATED`. Responses never contain marks, feedback, selection
decisions, interviewer identities or other candidates' data.

State-changing booking routes accept an `Idempotency-Key` header (8–128 chars). Repeating a request
with the same key and body replays the first response (header `Idempotent-Replayed: true`); the same
key with a different body is `409 CONFLICT`.

### `POST /api/booking/session`
`{ "token": "<token from /booking#t=…>" }` → sets the `dv_cand` cookie and returns the candidate details (below).
`401` if the token is unknown, expired or revoked. Rate limit: 20 per 10 minutes per IP.

### `GET /api/booking/details`
```json
{ "application": { "applicationId": "DV-…", "fullName": "…", "applicationType": "internship_domain",
    "selections": [{ "slug": "iot", "name": "Internet of Things (IoT)" }], "customField": null, "status": "interview_booked" },
  "booking": { "bookingId": "BK-…", "interviewDate": "2026-12-15", "slotId": 1, "timeLabel": "10:30 AM – 11:00 AM",
    "startTime": "2026-12-15T05:00:00.000Z", "endTime": "2026-12-15T05:30:00.000Z", "interviewMode": "offline",
    "meetingLink": null, "officeAddress": "Shop no. 15, …", "officeMapUrl": "https://…", "status": "confirmed",
    "canReschedule": true, "rescheduleBlockedReason": null },
  "canBook": false }
```

### `GET /api/booking/availability`
Candidate-specific availability for the 7 calendar days starting tomorrow (IST):
```json
{ "timezone": "Asia/Kolkata", "bookingOpen": true, "closedReason": null, "offlineInterviewsEnabled": true,
  "days": [ { "date": "2026-12-15", "bookable": true,
              "slots": [ { "slotId": 1, "label": "10:30 AM – 11:00 AM", "period": "morning", "seatsAvailable": 1, "state": "available" } ] },
            { "date": "2026-12-19", "bookable": false, "slots": [] } ] }
```
`state` is `available` (1–2 seats), `full` (company-wide capacity reached), `unavailable_for_selection`
(no eligible interviewer free) or `current` (the candidate's own slot while rescheduling).
`bookingOpen` is false, with a `closedReason`, while the selected domains' interviewers are not fully configured.

### `POST /api/booking/confirm`
`{ "date": "2026-12-15", "slotId": 1, "mode": "online" | "offline" }` → `201` with the details plus
`"confirmationEmail": "sent" | "failed"`.

| Status | Code | When |
|---|---|---|
| 400 | `BOOKING_NOT_ALLOWED` | Date not a weekday from tomorrow to +7 days, or offline chosen with no office address |
| 409 | `SLOT_FULL` | Slot full, or no eligible interviewer free in it (taken during confirmation) — refresh availability |
| 409 | `BOOKING_NOT_ALLOWED` | Interviewers not configured for the selection, or the application cannot book |
| 409 | `CONFLICT` | Already booked |

### `POST /api/booking/reschedule`
`{ "date": "…", "slotId": 5, "mode": "online" }` (`mode` optional) → `200` with the updated details.
Allowed once per candidate, before the interview starts, to a different slot in the booking window.
`409 RESCHEDULE_NOT_ALLOWED` once used or after the start time; `409 SLOT_FULL` if the new slot is taken
(the original booking is unchanged and the allowance is not used).

## Staff authentication (Phase 5)

Staff sessions use the HttpOnly `dv_staff` cookie (SameSite=Strict, path `/api`, 12 hours). Only a
SHA-256 hash of the session token is stored. There is no public registration endpoint.

| Method & path | Body | Notes |
|---|---|---|
| `POST /api/auth/login` | `{ email, password }` | `200 { user }` and sets the cookie. `401` with one generic message for wrong password, unknown email or inactive account. Rate limits: 30 / 15 min per IP, 8 / 15 min per email → `429`. |
| `POST /api/auth/logout` | — | `204`; deletes the session. |
| `GET /api/auth/me` | — | `{ user: { id, name, email, role, mustChangePassword, lastLoginAt } }` or `401`. |
| `POST /api/auth/change-password` | `{ currentPassword, newPassword }` | Signs out the account's other sessions. Allowed while a password change is required. |
| `POST /api/auth/forgot-password` | `{ email }` | Always `200` with the same message; emails a 1-hour single-use link if the account exists. |
| `POST /api/auth/reset-password` | `{ token, newPassword }` | Completes both account-setup (72 h) and reset (1 h) links; single use; signs out all sessions. |

Passwords: 12–128 characters with upper-case, lower-case and a digit; stored as Argon2id hashes.
While `mustChangePassword` is true (first admin sign-in) every other staff route returns `403`.

## Interviewer API (role `interviewer`; own interviews only)

Requests for an interview that does not exist **or is assigned to someone else** both return `404`.

| Method & path | Notes |
|---|---|
| `GET /api/interviewer/dashboard` | Counts (today, upcoming, completed, pending evaluations, selected, rejected, on hold, absent) and today's list. |
| `GET /api/interviewer/interviews` | Query: `view=today\|upcoming\|all\|completed\|evaluations`, `date`, `domain` (slug or `ai-in-my-field`), `mode`, `bookingStatus`, `evaluationStatus=pending\|evaluated`, `q` (name, email, application or booking ID), `page`, `pageSize` (≤ 50). Returns `{ items, page, pageSize, total }`. |
| `GET /api/interviewer/interviews/:bookingId` | Candidate details, selections, additional information, resume metadata, meeting link / office address, reschedule history, evaluation, `canEvaluate`. |
| `PATCH /api/interviewer/interviews/:bookingId/meeting-link` | `{ meetingLink }` (https only, no credentials). Online, confirmed, not yet ended. Emails the candidate when the link is added or changed: `{ meetingLink, emailStatus: "sent" \| "failed" \| "unchanged" }`. |
| `POST` or `PATCH /api/interviewer/interviews/:bookingId/evaluation` | Present: `{ attendance: "present", marks: 0–100 integer, feedback (≥ 10 chars), selectionStatus }`. Absent: `{ attendance: "absent", selectionStatus: "pending" \| "rejected", feedback? }` (no marks). Only after the interview start time. Sets the booking to `completed` / `no_show`. Never emailed or shown to candidates. |
| `GET /api/interviewer/resumes/:bookingId[?download=1]` | Streams the PDF with `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, no-store`. |

## Administrator API — interviewer accounts (role `admin`)

| Method & path | Notes |
|---|---|
| `GET /api/admin/interviewers` | Accounts with rotation position, set-up status, eligible domains, upcoming / completed counts. |
| `POST /api/admin/interviewers` | `{ name, email }` → `201 { interviewer, setupEmail }`. Takes the next rotation position and emails a 72-hour set-password link (no plaintext passwords). `409` for an existing email. |
| `PATCH /api/admin/interviewers/:id` | `{ name?, isActive? }`. Deactivation is refused with `409` while the interviewer has upcoming interviews. Audited. |
| `POST /api/admin/interviewers/:id/password-link` | Re-sends a set-up link (if no password yet) or a reset link. |

## Administrator API (Phase 6, role `admin`)

| Area | Endpoints |
|---|---|
| Dashboard | `GET /api/admin/dashboard` — totals, 7-day slot utilisation, interviewer workload, rotation state, analytics (by domain/field — multi-selection counts once per selected domain — daily trends, completion, selection, morning/afternoon, online/offline). |
| Applications | `GET /api/admin/applications` (`q`, `type`, `domain`, `field`, `status`, `from`, `to`, `archived=active\|archived\|all`, `page`, `pageSize`) · `GET /:id` (Mongo id or `DV-…`) · `PATCH /:id` (`fullName`, `email`, `phone`, `additionalInformation`, `domainSlugs` / `fieldSlugs`, `customField`, `reassignInterviewerId`) · `POST /:id/archive` · `POST /:id/recover` · `GET /:id/resume[?download=1]` |
| Bookings | `GET /api/admin/bookings` (same filters as the interviewer list plus `interviewerId`) · `GET /:bookingId` · `GET /:bookingId/resume` · `GET /:bookingId/reassign-options` · `PATCH /:bookingId/reassign` `{ interviewerId, reason? }` · `POST /:bookingId/reschedule` `{ date, slotId, mode?, reason? }` (overrides the candidate's once-only limit; capacity/eligibility still apply) · `POST /:bookingId/cancel` `{ reason, allowRebook }` |
| Calendar | `GET /api/admin/calendar?start=YYYY-MM-DD&days=1..7[&interviewerId&domain&mode]` |
| Eligibility | `GET /api/admin/eligibility` · `PUT /api/admin/eligibility` `{ dryRun, domains: [{ slug, requiredInterviewerCount, eligibleInterviewerIds }] }` → `{ saved, conflicts, warnings }`. Removing an interviewer who has confirmed upcoming interviews for that domain is a blocking conflict. |
| Rotation | `PUT /api/admin/rotation` `{ order: [all interviewer ids] }` |
| Evaluations | `GET /api/admin/evaluations` (`selectionStatus`, `attendance`, `interviewerId`, `domain`, `q`) · `PATCH /api/admin/evaluations/:bookingId` `{ selectionStatus }` (absent → only pending/rejected). |
| Email logs | `GET /api/admin/email-logs` (`status`, `type`, `q`) · `POST /api/admin/email-logs/:id/retry` — rebuilds the email from current data with a fresh link, same log entry. |
| Reports | `GET /api/admin/reports/export?type=applications\|bookings\|evaluations\|selected\|rejected&format=xlsx\|csv[&from&to&domain&field&interviewerId]` |
| Settings | `GET` / `PATCH /api/admin/settings` — company details, office address (empty disables offline interviews), map link, about, FAQ, privacy, terms, `dataRetentionMonths`, `emailNotes` (optional paragraph per candidate email type). |
| Audit | `GET /api/admin/audit-logs` (`action` prefix, `entityType`) |
| Retention | `POST /api/admin/maintenance/retention` `{ dryRun }` — anonymises finished applications older than the retention period and deletes their resumes. |

Conflicts (`409`) are returned whenever an action would break a scheduling rule (slot full, interviewer busy or
ineligible, interview already started, archive with an upcoming interview, duplicate email/phone on recovery or edit).

## Email administration (Phase 7, role `admin`)

| Method & path | Notes |
|---|---|
| `GET /api/admin/email/status` | `{ configured, host, port, security, fromName, fromAddress, smtpUser (masked), appPasswordSet }` — never returns the password. |
| `POST /api/admin/email/verify` | Logs in to the SMTP server without sending: `{ ok, reason }`. Rate limit 10 / 10 min. |
| `POST /api/admin/email/test` | `{ to? }` (defaults to the signed-in admin). Sends one logged test email: `{ status, logId, to }`. Rate limit 5 / 10 min. |
| `POST /api/admin/maintenance/daily` | Runs the daily maintenance now: `{ interruptedEmails, emailsRetried, emailsSent, emailsStillFailing, stoppedForQuota, staleUploadsRemoved }`. |

The same maintenance runs daily at 09:00 IST as a **private** Vercel scheduled function (`backend/api/maintenance.ts`,
schedule `daily-maintenance` in `backend/vercel.json`). It has no public URL.
