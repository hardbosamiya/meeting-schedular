# Administrator user guide

Sign in at **/staff/login**. The first administrator is created once with `npm run admin:create`
and must change the password at first sign-in.

## First-time setup checklist
1. **Website Settings** — check the company name, office address (shown for offline interviews; leave empty
   to disable offline interviews), Google Maps link, contact email/phone, About text and FAQ.
2. **Interviewers → Add interviewer** five times. Each receives an email link to choose a password (valid 72 h).
3. **Domain Eligibility** — tick who interviews for each domain:
   * AI/ML, Data Science, Research Intern, Digital Marketing, BDE, AI in my field: all five (required = 5).
   * Full Stack Development: exactly three (required = 3).
   * Internet of Things (IoT): exactly one (required = 1).
   A row shows **Open** when its active ticked interviewers equal *Required*; until then candidates cannot
   book for that domain. Use **Review & save** — changes that would leave a booked interview with an
   ineligible interviewer are refused until you reassign or reschedule those interviews.
4. **Rotation order** (bottom of Domain Eligibility) — the round-robin order for new bookings.

## Daily work
* **Dashboard** — live totals, slot utilisation for the next 7 days, interviewer workload, the next
  interviewer in the rotation and analytics. Domain counts include every domain a candidate selected,
  so they add up to more than the number of applications.
* **Applications** — search and filter; open one to see the resume, booking, evaluation and emails.
  **Edit** changes contact details or selections. Changing domains re-checks the interviewer; if they are no
  longer eligible you must pick an eligible replacement in the same step. **Archive** hides the application,
  revokes the candidate's links and frees the email/phone (cancel any upcoming interview first);
  **Recover** restores it if no newer active application uses the same email or phone.
* **Interview Bookings** — every interview. Open one to:
  * **Reassign** to another interviewer (only eligible, active, free interviewers are offered; the meeting link
    is cleared so the new interviewer adds their own);
  * **Reschedule** (you may override the candidate's one-reschedule limit; slot capacity still applies);
  * **Cancel** with a reason, choosing whether the candidate may book again. The candidate is emailed.
* **Interview Calendar** — day or week view of the eight slots with seats (x/2), candidates, interviewers and mode.
  Weekends are shown closed.
* **Evaluations / Selected Candidates** — marks, feedback and decisions. You can change the decision;
  candidates are never told automatically.
* **Email Logs** — every email with its status. **Retry** a failed email; it is rebuilt with current details.
* **Reports and Exports** — Excel or CSV for applications, bookings, evaluations, selected and rejected
  candidates, filtered by date range, domain, field or interviewer.
* **Audit Logs** — who did what and when.

## Data retention
Website Settings → **Data retention**: choose how many months to keep finished applications, then
**Check what would be deleted** and, if correct, **Delete permanently**. This removes names, contact details,
resumes and feedback text of archived/cancelled/closed/completed applications older than the period, keeping
anonymous counts for statistics. It cannot be undone.
