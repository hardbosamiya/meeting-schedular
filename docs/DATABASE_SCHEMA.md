# Database schema

MongoDB Atlas (must be a replica set — every Atlas tier, including free M0, is). Models live in
`backend/src/models/`. Run `npm run db:setup` to create collections, install validators, build
indexes and seed reference data; it is safe to re-run and never overwrites admin edits.

Dates of interviews are stored as **IST calendar strings** (`"2026-12-15"`) plus a `slotId` (1–8),
with absolute UTC `startTime`/`endTime` derived from them. Times are never stored in local server time.

## Collections

| Collection | Purpose | Key constraints |
|---|---|---|
| `users` | Admins and interviewers | unique `email`; unique `rotationPosition` among interviewers; `passwordHash` never selected by default |
| `sessions` | Staff sessions | unique `tokenHash`; TTL on `expiresAt` |
| `domains` | 7 internship domains + the "AI in my field" eligibility row | unique `slug`; holds `eligibleInterviewerIds` and `requiredInterviewerCount` |
| `ai_fields` | 10 "AI in my field" options | unique `slug` |
| `applications` | One per candidate (all selections inside) | unique `applicationId`; **partial unique** `normalizedEmail` and `normalizedPhone` where `isActive: true` |
| `resume_uploads` | Staging of uploaded resumes until claimed | unique `fileId` |
| `resumes.files` / `resumes.chunks` | GridFS resume storage (Phase 3) | private — never publicly addressable |
| `interview_bookings` | One interview per application | unique `bookingId`; **partial unique** `applicationId` where `isActive: true` |
| `slot_inventory` | Company-wide seats per date+slot | unique `{date, slotId}`; **collection validator** keeps `reservedSeats` within 0..2 |
| `interviewer_reservations` | Interviewer occupancy per slot | **unique `{interviewerId, date, slotId}`**; unique `bookingId` |
| `rotation_state` | Single round-robin pointer (`key: "global"`) | unique `key`; `version` for optimistic checks |
| `interview_evaluations` | Confidential marks/feedback | unique `bookingId`; validator keeps `marks` within 0..100 |
| `access_tokens` | Hashed candidate/staff link tokens | unique `tokenHash`; TTL 30 days after expiry |
| `idempotency_keys` | Replay protection for bookings | unique `keyHash`; TTL |
| `rate_limits` | Fixed-window counters | unique `key`; TTL |
| `email_logs` | Every email attempt with status | indexed by status/date |
| `audit_logs` | Staff actions | indexed by date, entity, actor |
| `system_settings` | Company info, office address, FAQ, legal text, retention | unique `key: "global"` |

## Changes from the suggested schema (and why)

* **Eligibility lives on `domains`, not `users.eligibleDomainIds`.** Each matrix row is one document,
  so a row update is atomic and the "exactly N interviewers" check reads one document. The per-user
  view is derived by query. Storing it in both places would allow them to disagree.
* **`requiredInterviewerCount`** added to domains (admin-editable; see ARCHITECTURE.md decisions).
* **"AI in my field" is a row in `domains`** (`category: "ai_in_my_field"`) so it appears in the
  eligibility matrix like any other row; it is not offered as an internship domain publicly.
* **`resume_uploads`** added to support the two-step upload that fits Vercel's request-size limit and
  to clean up orphaned GridFS files.
* **`sessions`, `idempotency_keys`, `rate_limits`** added because serverless functions cannot keep this state in memory.
* **Booking history** is kept inside the booking (`previousBookingHistory`), and a reschedule updates
  the booking in place, so `bookingId` stays stable for the candidate.
* **`adminRescheduleCount`** is separate from the candidate's `rescheduleCount`, so an admin override
  never consumes the candidate's one allowed reschedule.

## Why these constraints guarantee correctness

* **No duplicate applications**: two concurrent submissions with the same email/phone both try to
  insert an active document; the partial unique index admits exactly one (tested with 10 parallel inserts).
* **Never more than 2 per slot**: seats are taken with `findOneAndUpdate({date, slotId, reservedSeats: {$lt: 2}}, {$inc: 1})`;
  the collection validator rejects any write outside 0..2 even if code is wrong (tested with 20 parallel attempts).
* **No interviewer double-booking**: unique `{interviewerId, date, slotId}` reservation.
* **One active interview per application**: partial unique index on `applicationId`.
