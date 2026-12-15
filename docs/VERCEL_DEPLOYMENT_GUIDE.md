# Vercel deployment guide

The website and the API deploy together as **one Vercel project** from the repository root:

It contains three [Vercel services](https://vercel.com/docs/services) (a beta feature), defined in `/vercel.json`:

* `frontend` (public, every path except `/api`): the website; unknown paths fall back to `index.html`.
* `backend` (public, `/api/*`): the Express API, entry point `backend/src/index.ts`.
* `maintenance` (internal, no public address): run daily at 9:00 AM IST (email retries, clean-up).

No bindings are needed: the browser calls `/api` on the same domain and no service calls another.

One project means one domain: cookies are first-party, no CORS is needed, and rate limits see each visitor's real IP.
All settings are in `/vercel.json`; nothing needs editing between deployments.

## 1. MongoDB Atlas
1. Create a project and a cluster at <https://cloud.mongodb.com>. Choose **AWS / Mumbai (ap-south-1)**: the API runs in
   Vercel's Mumbai region (`bom1`). If your cluster is elsewhere, change `regions` in `vercel.json` to the closest one.
2. **Database Access** → Add user → username + a long generated password → role *Read and write to any database*.
3. **Network Access** → Add IP → `0.0.0.0/0`. Vercel functions have no fixed IP on standard plans, so the strong
   database password is what protects the data.
4. **Connect → Drivers** → copy the connection string and put the user and password into it.

The free M0 tier works (it supports transactions) but holds only 512 MB, including resumes.

## 2. Prepare the database (once, from your computer)
Fill in `backend/.env` (see ENVIRONMENT_VARIABLES.md), then:

```powershell
npm run db:setup
npm run admin:create
```

`db:setup` creates the indexes that prevent double-booking and duplicates. **The system is not safe to use without it.**
Run it again after any update that changes the database models.

## 3. Push to GitHub
Never commit `backend/.env`, and never put real values into `.env.example`.

## 4. Create the Vercel project
1. <https://vercel.com/new> → import the repository.
2. **Root Directory**: leave as the repository root. Build settings come from `vercel.json`; if asked for a Framework Preset, choose **Services**.
3. Add the environment variables below (Production), then **Deploy**.

| Variable | Value |
|---|---|
| `MONGODB_URI` | Atlas connection string |
| `MONGODB_DB_NAME` | the same name as in `backend/.env` |
| `FRONTEND_URL` | the site's exact address, e.g. `https://your-project.vercel.app` (https, no path) |
| `SESSION_SECRET` | 48 random bytes (command in ENVIRONMENT_VARIABLES.md) |
| `SMTP_USER`, `SMTP_APP_PASSWORD`, `EMAIL_FROM_ADDRESS` | Gmail settings (EMAIL_SETUP_GUIDE.md) |
| `EMAIL_FROM_NAME` | `DATA VIDWAN` |
| `NODEJS_HELPERS` | `0` |

Do **not** add `NODE_ENV`, `PORT`, `BACKEND_URL`, `VITE_API_BASE_URL`, `ADMIN_EMAIL` or `ADMIN_INITIAL_PASSWORD`.

`FRONTEND_URL` must match the address people use. If it does not, every form fails with "Your session has expired" /
"Request origin not allowed", and email links point to the wrong place. After changing any variable: Deployments → ⋯ → **Redeploy**.

## 5. Custom domain (optional)
Project → Settings → Domains → add the domain and follow the DNS instructions. Then set `FRONTEND_URL` to it and redeploy.

## 6. Check the live site
Open `https://YOUR-SITE/api/health` — it should show `"status":"ok"`. Then work through PRODUCTION_CHECKLIST.md.

## Updating later
Push to `main`; Vercel builds and publishes it. Roll back from Deployments → an earlier one → **Instant Rollback**.
Preview deployments have different addresses, so forms are refused there (by design: they would use the live database).

## Plan
Vercel's Hobby plan is for personal, non-commercial use. A company recruitment site needs **Pro**.

## Troubleshooting
| Symptom | Cause |
|---|---|
| `/api/health` gives 500 | A variable is missing or invalid. Project → Logs names it ("Invalid environment configuration"). |
| `/api/health` gives 503 | Atlas unreachable: check `MONGODB_URI`, the password, and Network Access. |
| Forms say "session has expired" | `FRONTEND_URL` does not match the address in the browser. |
| "Booking is not available yet" | Interviewers or Domain Eligibility are not fully set up (ADMIN_USER_GUIDE.md). |
| Emails fail | Admin → Email Logs shows the reason. |
