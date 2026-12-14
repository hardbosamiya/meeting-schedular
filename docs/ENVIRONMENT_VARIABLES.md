# Environment variables

The backend validates its configuration at start-up (`backend/src/config/env.ts`) and refuses to
start with a clear message if something required is missing. Secret values are never printed.

Local development: copy `backend/.env.example` to `backend/.env`. Production: set the same names in
the Vercel project settings (Settings → Environment Variables). **Never commit real values.**

## Backend

| Variable | Required | Example / default | Notes |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `production` on Vercel |
| `PORT` | no | `4000` | local server only |
| `MONGODB_URI` | **yes** | `mongodb+srv://…` | Atlas → Database → Connect → Drivers |
| `MONGODB_DB_NAME` | no | `data_vidwan` | |
| `FRONTEND_URL` | **yes** | `https://careers.example.com` | must be https and not localhost in production; used for email links and the Origin check |
| `BACKEND_URL` | no | | only if the API is called from a different origin |
| `SESSION_SECRET` | **yes** | 48+ random chars | `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `SMTP_HOST` | no | `smtp.gmail.com` | |
| `SMTP_PORT` | no | `465` | implicit TLS |
| `SMTP_USER` | for email | your Gmail address | |
| `SMTP_APP_PASSWORD` | for email | 16-char App Password | never the normal Gmail password (see EMAIL_SETUP_GUIDE.md, Phase 7) |
| `EMAIL_FROM_NAME` | no | `DATA VIDWAN` | |
| `EMAIL_FROM_ADDRESS` | for email | | usually equals `SMTP_USER` |
| `COMPANY_NAME` | no | `DATA VIDWAN` | initial value; editable in admin settings |
| `COMPANY_EMAIL` | no | | initial value |
| `COMPANY_PHONE` | no | | initial value |
| `OFFICE_ADDRESS` | no | `Shop no. 15, 3rd floor, 4D Square Mall, Motera, Ahmedabad, Gujarat 380005` | **offline interviews stay disabled until set** (here or in admin settings) |
| `OFFICE_MAP_URL` | no | `https://www.google.com/maps/search/?api=1&query=Data+Vidwan+4D+Square+Mall+Motera+Ahmedabad` | optional Google Maps link |
| `APP_TIMEZONE` | no | `Asia/Kolkata` | only this value is accepted |
| `ADMIN_EMAIL` | once | | used by `npm run admin:create` |
| `ADMIN_INITIAL_PASSWORD` | once | | ≥12 chars with upper, lower, digit; **remove after first use** |
| `CORS_ALLOWED_ORIGINS` | no | | comma-separated extra origins (normally unnecessary) |

`COMPANY_*` and `OFFICE_*` are only used to seed the settings document the first time `db:setup`
runs; afterwards the administrator edits them in Website Settings.

## Frontend

| Variable | Required | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | no | leave empty — the app calls `/api` on its own origin |
| `VITE_DEV_API_TARGET` | no | dev only; where Vite proxies `/api` (default `http://localhost:4000`) |
