# Test report

**Run date:** 14 December 2026 (local Windows 11 machine, Node 24.21). All results below come from actual runs.

| Suite | Tool | Files | Tests | Result |
|---|---|---|---|---|
| Shared rules (dates, slots, validation) | Vitest | 1 | 18 | ✅ all passed |
| Backend integration (real MongoDB 8 replica set in memory, mock SMTP) | Vitest + Supertest | 9 | 141 | ✅ all passed |
| End-to-end in a real browser (desktop 1366×900 and Pixel 7 mobile) | Playwright (Chromium) | 3 | 16 | ✅ all passed |
| Accessibility (WCAG 2.1 A/AA, serious + critical) | axe-core in Playwright | (in e2e) | 5 | ✅ no violations |
| Type checking (shared, backend, frontend) | TypeScript 5.9 strict | — | — | ✅ no errors |
| Production build | Vite 8 / tsc | — | — | ✅ |
| Dependency audit | npm audit | — | — | ✅ 0 vulnerabilities |

Commands: `npm test`, `npm run test:e2e`, `npm run typecheck`, `npm run build`, `npm audit`.
No real email is sent by any automated test (mock transport; e2e forces SMTP settings empty).

## Coverage of the required test list

| Area | Required check | Where |
|---|---|---|
| **Applications** | valid application; multiple domains; multiple AI fields; "Other" validation | `applications.test.ts`, `shared.test.ts`, e2e `candidate.spec.ts` |
| | missing fields; invalid email / phone | `shared.test.ts`, `applications.test.ts`, e2e validation test |
| | invalid resume format; > 4 MB; exactly 4 MB accepted | `applications.test.ts`, e2e (PNG rejected) |
| | duplicate email; duplicate phone (different format); aliases treated as different | `applications.test.ts`, e2e duplicate test |
| | concurrent duplicate applications (10 parallel inserts, 4 parallel API submissions) | `database.test.ts`, `applications.test.ts` |
| | failed upload / orphan clean-up; recovery (generic answer, rate limit) | `applications.test.ts`, `email.test.ts` |
| **Scheduling** | eight slots; Saturday/Sunday unavailable; same-day rejected; 7-day window; IST date handling | `shared.test.ts`, `booking.test.ts`, e2e |
| | two per slot; third rejected; online/offline share capacity | `booking.test.ts` |
| | interviewer double-booking prevention; restricted domains; intersection; no common interviewer | `booking.test.ts`, `database.test.ts`, `applications.test.ts` |
| | rotation 1→5→1; across days; across restart; skips busy / ineligible / inactive | `booking.test.ts` |
| **Critical IoT test** | IoT booked → 2nd IoT rejected → AI/ML accepted → 3rd rejected | `booking.test.ts` ("CRITICAL IoT test") |
| **Concurrency** | 10 simultaneous requests for one slot → exactly 2, different interviewers, counter = 2, rotation version = 2 | `booking.test.ts` (run 4× without flakiness) |
| | 5 simultaneous bookings → 5 different interviewers; double-click → one booking, one seat | `booking.test.ts` |
| **Rescheduling** | first succeeds; second fails; invalid date; full slot keeps original and allowance; old slot released; admin override audited; confirmation email | `booking.test.ts`, `admin.test.ts`, e2e |
| **Auth & authorisation** | invalid login; admin login; interviewer login; admin API blocked for interviewers/anonymous | `staff.test.ts`, e2e |
| | interviewer opening another's booking or resume → 404 | `staff.test.ts`, e2e |
| | expired and revoked booking tokens; candidate cannot see evaluations | `booking.test.ts`, `staff.test.ts` |
| **Evaluations** | 0 and 100 accepted; −1, 101, decimals, missing feedback rejected; absent handled; visible to staff, hidden from candidates | `shared.test.ts`, `staff.test.ts`, `admin.test.ts` |
| **Email** | acknowledgment, confirmation, meeting link (and change), reschedule, cancellation (with/without rebooking), recovery, staff setup/reset | `applications.test.ts`, `booking.test.ts`, `staff.test.ts`, `admin.test.ts` |
| | SMTP failure recorded without undoing the action; temporary failure retried; quota stops the daily job; admin retry | `applications.test.ts`, `email.test.ts`, `admin.test.ts` |
| | no automatic result emails; no reminder types exist | `email.test.ts`, `staff.test.ts` |
| **Admin** | dashboard figures; applications edit/archive/recover; reassign/cancel/reschedule; calendar; eligibility safeguard; rotation order; exports (XLSX valid, CSV formula injection); retention | `admin.test.ts`, e2e `staff.spec.ts` |
| **Security** | CSRF (missing, mismatched, foreign origin); operator-key bodies; oversized/malformed JSON; headers; rate limits; log scrubbing; filename sanitising; client IP | `app.test.ts`, `database.test.ts`, `security.test.ts` |
| **Accessibility & mobile** | axe on landing, form (with errors), booking page, staff login, both dashboards; dialog focus trap and Escape; full candidate journey on Pixel 7 | e2e `a11y.spec.ts`, `candidate.spec.ts` (mobile project) |

## Issues found and fixed during Phase 8
* **Text contrast below WCAG AA** (axe): teal section labels (3.3:1), blue links (4.3:1), dropdown placeholder (2.6:1),
  green gradient text. Brand text colours darkened (blue #1f6aa5 5.7:1, teal #1c7266 5.8:1), placeholders darkened.
* **Large public bundle** (706 KB): form and booking popups and the booking page are now loaded on demand (preloaded when idle):
  main bundle 390 KB (121 KB gzipped).
* **Logs could contain personal data** from database error messages: free-text log values are now scrubbed.
* **Client IP on Vercel**: now taken from `x-vercel-forwarded-for`.

## Not yet verified (needs the deployed environment or your accounts)
* Real Gmail delivery (run `npm run email:smoke` locally, and "Send test email" on the deployed admin panel).
* MongoDB Atlas (tests use the same MongoDB engine version in memory, as a replica set with transactions).
* Vercel: 4 MB upload through the platform, the scheduled daily job, cookies over HTTPS, rate limiting by real client IP.
* Real resume rendering in the staff preview with a real-world PDF (e2e uploads a valid generated PDF).
These are Phase 9 checks.
