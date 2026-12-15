# Production checklist

## Before launch
- [ ] No real secret is in the repository; any that ever was has been replaced
- [ ] Vercel Pro plan (commercial use)
- [ ] `npm run db:setup` run against the production database
- [ ] `npm run admin:create` run; password changed at first sign-in; `ADMIN_INITIAL_PASSWORD` removed from `backend/.env`
- [ ] Website Settings: office address, email, phone, About text, FAQ
- [ ] Privacy policy and terms reviewed and completed (they are templates)
- [ ] Five interviewers added and their passwords set
- [ ] Domain Eligibility: every row shows **Open** (Full Stack 3, IoT 1, the rest 5)

## On the live site
- [ ] `/api/health` shows `ok`
- [ ] Admin → Email Logs → Check connection, then Send test email
- [ ] Apply with a real PDF close to 4 MB; the booking popup opens
- [ ] Book online and offline interviews; confirmation emails arrive and their links open
- [ ] Interviewer sees the candidate, previews the resume, adds a meeting link; the candidate is emailed
- [ ] Reschedule once; a second attempt is refused
- [ ] Vercel → Schedules lists `daily-maintenance`; run it once
- [ ] Archive the test applications

## Regularly
- [ ] Email Logs for failures · Atlas storage use · Audit Logs · data-retention clean-up
