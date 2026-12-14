# Architecture

## Overview

```
Browser ──► Vercel project "frontend"  (React + Vite single-page app)
              │  /api/*  is rewritten (proxied) to ─►  Vercel project "backend"
              │                                          Express app in ONE serverless function (backend/api/index.ts)
              │                                          routes → services → Mongoose models
              │                                                │
              └─ same-origin, first-party cookies              ├─► MongoDB Atlas (replica set → transactions)
                                                               │     collections + GridFS bucket for resumes
                                                               └─► Gmail SMTP via Nodemailer (TLS, port 465)
```

## Repository layout

```
data-vidwan-recruitment/
  shared/      @dv/shared — constants, Zod schemas, IST date helpers, API types (used by BOTH sides)
  backend/     @dv/backend — Express + Mongoose API
    api/         Vercel function entry (index.ts exports the Express app)
    src/
      config/      env validation, cached MongoDB connection
      middleware/  security headers, CSRF, CORS, rate limit, validation, errors
      models/      Mongoose schemas + indexes (see DATABASE_SCHEMA.md)
      routes/      Express routers
      services/    business logic (no HTTP concerns)
      utils/       crypto, logger, errors
    scripts/     db:setup, admin:create, dev:memory
    tests/       Vitest + Supertest, in-memory MongoDB replica set
  frontend/    @dv/frontend — React 19, Vite 8, Tailwind 4, React Router 7, TanStack Query
  docs/        this documentation
  reference/   official logo and design references
```

Because validation schemas live in `shared/`, the browser and the server enforce exactly the
same rules (names, emails, E.164 phones, slot ids, the booking window, evaluation rules).

## Serverless design rules

| Rule | How it is met |
|---|---|
| No long-running server | `createApp()` builds the app without `listen()`; Vercel invokes it per request. `server.ts` is used only locally. |
| Connection reuse | The Mongoose connection promise is cached on `globalThis` (`src/config/db.ts`), shared by warm invocations and concurrent cold starts. |
| No in-memory state | Rate limits, sessions, idempotency keys, rotation pointer, email logs: all MongoDB collections. Expired documents are removed by TTL indexes. |
| No local files | Resumes are streamed straight into GridFS. |
| No background timers | Emails are sent within the request that triggers them and recorded in `email_logs`; failures are retried by an administrator (or an optional daily Vercel scheduled job, added in Phase 7). |
| Request body limit (4.5 MB) | Resume upload is a separate raw `application/pdf` request capped at 4 MB — no multipart or Base64 overhead. |

## Request pipeline (backend)

`requestId → helmet security headers → CORS (allow-list only) → Cache-Control: no-store →
cookie parser → JSON body (100 kB) → reject "$"/dotted keys → ensure DB connection →
CSRF check (state-changing requests) → router → 404 → error handler`

All errors leave the API as `{ "error": { "code", "message", "fields?", "requestId" } }`.
Stack traces and database messages are logged server-side only.

## Security model (summary)

* **Staff** (admin, interviewer): opaque random session token in an `HttpOnly; Secure; SameSite=Strict`
  cookie; only its SHA-256 hash is stored (`sessions`). Argon2id password hashes. Phase 5.
* **Candidates**: no accounts. A 256-bit random link token is emailed; only its hash is stored
  (`access_tokens`), with expiry and revocation. The token travels in the URL fragment (`#t=…`)
  so it never reaches server logs or `Referer` headers, and is exchanged for a short-lived cookie. Phase 4.
* **CSRF**: Origin allow-list + double-submit token (`dv_csrf` cookie echoed in `X-CSRF-Token`).
* **Injection**: every input is parsed by Zod into primitives; bodies with `$`/dotted keys are refused;
  React escapes all output; admin-editable text is rendered as plain text.

See SECURITY_GUIDE.md (Phase 8) for the full threat model.

## Decisions taken with recommended defaults

Phase 1 raised questions that were not answered explicitly; these defaults were applied and are easy to change:

1. **Eligibility counts** are stored per domain as an admin-editable `requiredInterviewerCount`
   (initially 5 / Full Stack 3 / IoT 1). A domain is bookable only when its active eligible
   interviewer count equals that number.
2. **Admin cancellation** will offer the admin a choice: allow the candidate to rebook via their link,
   or close the application (Phase 6).
3. **Hosting cost** (Vercel Pro for commercial use, Atlas M0 512 MB limit) remains an open decision for Phase 9.
