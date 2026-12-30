# Daily Routine

A calm, paper-planner-style daily routine PWA. Plan study sessions, work
sprints and small to-dos on a repeating weekly schedule; see today's plan with
a live "now" block; tick blocks off; and get a **Web Push reminder when a block
ends — even when the tab, browser or installed app is closed**.

Built with **Laravel 13** (API) and **React 19 + Vite + TypeScript** (PWA), and
designed to run at **$0/month** on free tiers only:

| Piece | Service (free tier) | Purpose |
| --- | --- | --- |
| Frontend PWA | Vercel Hobby | Static React app + service worker |
| API | Render free Docker web service | Laravel API, dispatcher, password-reset mail |
| Database | **Neon Free Postgres** | Users, routines, completions, push subscriptions, delivery ledger |
| Scheduler | Cloudflare Workers free Cron Trigger (every 6 minutes) | Calls the secret-protected dispatch endpoint |
| Email | Resend free tier | Password-reset emails |

No Render Cron Job, no Render Postgres, no paid add-ons.

### Live deployment

- **PWA:** https://daily-routine-virid.vercel.app (Vercel project `daily-routine`, Root Directory `frontend`, auto-deploys `main`)
- **API:** https://daily-routine-api-p3p4.onrender.com (Render Blueprint `daily-routine`, service `daily-routine-api-p3p4`; Render appended the `-p3p4` suffix on creation. Push auto-deploy needs Render's GitHub connection; otherwise trigger Manual Deploy in Render or `render deploys create srv-dcpt52ss728c73d80e20`.)
- **Database:** Neon Free Postgres project `daily-routine` (`aws-ap-southeast-1`), pooled `DATABASE_URL`, migrations applied
- **Scheduler:** Cloudflare Worker is not deployed yet — see [Deploy the Cloudflare Worker](#5-deploy-the-cloudflare-worker)
- **Email:** `RESEND_API_KEY` is a placeholder and `MAIL_FROM_ADDRESS=onboarding@resend.dev` until a real Resend key is added in Render → `daily-routine-api-p3p4` → Environment. Password-reset email stays disabled until then; everything else works.

---

## Architecture

```
                    ┌──────────────────────────────┐
   Phone / desktop  │  Vercel: React PWA           │
   browser + PWA ◄──┤  Today, Routines, Settings   │
        │           │  Service worker (Web Push)   │
        │           └──────────────┬───────────────┘
        │ HTTPS JSON (Sanctum)     │
        ▼                          ▼
   Neon Free Postgres ◄──── Render free Docker web service: Laravel API
   (DATABASE_URL, SSL)      /api/* auth, routines, today, completions, push
        ▲                   /api/cron/dispatch-due (X-Cron-Secret)
        │                   sends Web Push with VAPID + Resend reset emails
        │                          ▲
        │                          │ POST every 6 minutes
        └────────────────── Cloudflare Worker cron (`scheduler/`)
```

- **Routine blocks** repeat on chosen weekdays with a start and end time in
  the user's timezone (kept in sync with their browser).
- **Today** shows a live Now card, Up next, the day's timeline and a progress
  count; ticking a block done is optimistic and persists to the API.
- **Reminders**: every 6 minutes the Cloudflare Worker POSTs to
  `/api/cron/dispatch-due` with `X-Cron-Secret`. Laravel looks for active
  routines whose end time fell inside the catch-up window (15 minutes by
  default), skips completed blocks, and sends a Web Push to each subscribed
  device. A delivery ledger makes runs idempotent and bounded retries.
- **Push** is standard Web Push with VAPID keys and a Workbox service worker.
  Tapping a notification opens `/today`.

### Why reminders can be up to ~6 minutes late (and why that keeps it free)

Neon Free includes 100 CU-hours of compute per month and suspends compute after
5 minutes idle. A once-a-minute dispatcher would keep Neon's minimum 0.25 CU
compute awake around the clock (~182.5 CU-hours/month) and exhaust the cap
mid-month. Running the Worker **every 6 minutes** lets Neon suspend between
runs and stays far inside the cap.

Six minutes is still less than Render's 15-minute idle timeout, so the API stays
warm, and the API's 15-minute catch-up window always contains at least two
scheduled runs. Every reminder is still delivered — just up to about six minutes
after the block's end time instead of within one minute.

Minute-accurate reminders are a one-line change to `crons` in
`scheduler/wrangler.toml` if you later move to a paid Neon plan or another
always-on database (see [Upgrading later](#upgrading-later)).

### Free-tier limits to know

Limits below are as understood at build time — confirm current numbers with
each provider before relying on them.

- **Neon Free**: 100 CU-hours compute and 0.5 GB storage per project; compute
  scales to zero after 5 minutes idle. With the 6-minute cron, usage is a few
  CU-hours per month.
- **Render free web service**: spins down after 15 minutes without inbound
  traffic (about a minute to wake); 750 instance-hours per calendar month.
  The 6-minute cron normally keeps the single service awake around the clock,
  using roughly 730–744 hours, so there is only a small buffer. If Render
  suspends the service for exceeding the quota, reminders stop until the next
  month.
- **Cloudflare Workers Free**: covers this tiny Worker and its cron trigger.
- **Vercel Hobby**: free for personal, non-commercial projects.
- **Resend Free**: daily/monthly send limits apply, and you need a verified
  sender address or domain. Until a domain is verified, Resend's test sender
  only delivers to your own account email.
- **iPhone/iPad push** requires **iOS 16.4 or later** and the app **added to
  the Home Screen** (see [Phone notification checklist](#phone-notification-checklist)).
  Android Chrome and desktop browsers (Chrome, Edge, Firefox) need only
  notification permission.

---

## Repository layout

```
daily-routine/
  backend/     Laravel 13 API: auth, routines, today, push, dispatcher, tests, Dockerfile
  frontend/    React 19 + Vite + TypeScript PWA, Workbox service worker, tests
  scheduler/   Cloudflare Worker cron trigger (plain ESM, no dependencies)
  docs/        Design spec and implementation plan
  render.yaml  Render Blueprint: one free Docker web service (no DB, no cron job)
  README.md    This file
```

---

## Requirements

- **PHP 8.3+** with `pdo_sqlite` (local tests), `pdo_pgsql`, `bcmath`, `zip`,
  `openssl`, `curl`, `mbstring` (production parity), and **Composer 2**
- **Node.js 20+** and npm (frontend and scheduler tests use built-in test
  runners on Node 20+; built with Node 26)
- A **GitHub** account (to connect the repo to Render and Vercel), plus free
  accounts at **Neon**, **Render**, **Vercel**, **Cloudflare** and **Resend**
- No CLI logins are required for the dashboards; the Cloudflare Worker is
  deployed with Wrangler (`npx wrangler`) or the Cloudflare dashboard.

---

## Local development

### 1. Backend (Laravel API on SQLite)

```sh
cd backend
composer install
cp .env.example .env
php artisan key:generate
touch database/database.sqlite        # PowerShell: New-Item database/database.sqlite -ItemType File
php artisan migrate
php artisan serve --host=127.0.0.1 --port=8000
```

- API base: `http://127.0.0.1:8000/api` (health: `GET /up`, `GET /api/ping`).
- SQLite is used locally; production uses Neon Postgres via `DATABASE_URL`.
- Password-reset and reminder emails default to `MAIL_MAILER=log` locally, so
  they are written to `backend/storage/logs/laravel.log` instead of sent.
- For local Web Push, add VAPID keys to `backend/.env` (see
  [Generate secrets](#generate-secrets)), set
  `VAPID_SUBJECT=mailto:you@example.com`, and restart the server. Without keys
  the app runs normally and shows an explicit "notifications not configured"
  state in Settings.
- Run the test suite (80 tests):

  ```sh
  php artisan test
  ```

  The VAPID key-generation test needs OpenSSL configured. If your PHP lacks a
  default `openssl.cnf`, set `OPENSSL_CONF` to your PHP's `extras/ssl/openssl.cnf`.

### 2. Frontend (Vite dev server)

```sh
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`. The default `.env.example` points at
`http://localhost:8000/api`.

- `VITE_API_BASE_URL` may end with `/` or omit `/api`; both are normalized.
- The service worker is disabled on the Vite dev server
  (`devOptions.enabled: false`). To exercise push notifications locally, use a
  production build on `localhost` (a secure context):

  ```sh
  npm run build
  npm run preview -- --host 127.0.0.1 --port 4173
  ```

  Add VAPID keys to `backend/.env`, and allow the preview origin in CORS with
  `FRONTEND_URL=http://localhost:5173,http://localhost:4173`. Restart
  `php artisan serve`, open `http://localhost:4173` (a secure context, so the
  service worker registers), enable notifications in Settings → **Send test
  notification**, then run `php artisan routine:dispatch-due` manually to test
  reminder sends without the Worker. On Windows with a portable PHP build, if
  push delivery fails with `cURL error 60` (SSL certificate), point
  `curl.cainfo` and `openssl.cafile` in that PHP's `php.ini` at a CA bundle
  such as `https://curl.se/ca/cacert.pem`; the production Docker image already
  installs system CA certificates.
- Checks: `npm test` (Vitest), `npm run typecheck`, `npm run build`,
  `npm run lint`.

### 3. Scheduler (Cloudflare Worker)

```sh
cd scheduler
node --test        # or: npm test
```

The Worker tests use Node's built-in test runner and make no network calls.

---

## Generate secrets

Run these from `backend/`; never commit the outputs.

| Secret | How to generate | Where it goes |
| --- | --- | --- |
| `APP_KEY` | `php artisan key:generate --show` | Render env var `APP_KEY` (keep the `base64:` prefix) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | `php artisan webpush:vapid` | Render env vars (same pair in both) |
| `CRON_SECRET` | `php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"` | Render env var `CRON_SECRET` **and** Cloudflare Worker secret `CRON_SECRET` (must match exactly) |
| `RESEND_API_KEY` | Resend dashboard → API Keys | Render env var `RESEND_API_KEY` |

`VAPID_SUBJECT` should be a contact you own, e.g.
`mailto:you@example.com` or an `https://` URL. If you ever regenerate VAPID
keys, existing device subscriptions become invalid — disable and re-enable
notifications on each device.

---

## Deploy (step by step)

You need the repo pushed to a GitHub repository first. The Render Blueprint,
Vercel config and Worker config all read from it.

### 1. Create the Neon database

1. Create a free project at [neon.tech](https://neon.tech) (pick the region
   closest to your Render region; `render.yaml` uses `singapore`).
2. In the Neon dashboard choose **Connect** and copy the connection string. It
   looks like:

   ```text
   postgresql://USER:PASSWORD@ep-xxxx-pooler.REGION.aws.neon.tech/neondb?sslmode=require
   ```

   Use the **pooled** connection string (host contains `-pooler`); the direct
   endpoint (without `-pooler`) also works. Keep `?sslmode=require` (Neon may
   also include `&channel_binding=require`; that is fine). Do not paste this
   string anywhere public.
3. Do not create tables by hand: the API container runs `php artisan migrate
   --force` on every boot. `DB_CONNECTION=pgsql` and `DATABASE_URL` are already
   wired in `render.yaml` and `backend/config/database.php`.

### 2. Verify a Resend sender

1. Create a free [Resend](https://resend.com) account and an API key
   (`re_...`).
2. Add and verify a sending domain or a single sender address. For a quick
   personal test you can use Resend's onboarding sender, which only delivers
   to your own Resend account email until you verify a domain.
3. Remember the verified address for `MAIL_FROM_ADDRESS`.

### 3. Deploy the API on Render

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, pick the repo. Render reads `render.yaml`
   and proposes one free Docker web service, `daily-routine-api`, with health
   check `/up`. It creates **no** database and **no** cron job. (Render may
   append a short unique suffix to the service name, e.g.
   `daily-routine-api-p3p4`; use the URL Render shows — for this repo's
   deployment it is `https://daily-routine-api-p3p4.onrender.com`.)
3. Fill every `sync: false` variable when prompted (you can also edit them
   later under the service's **Environment** tab):

   | Variable | Value |
   | --- | --- |
   | `APP_KEY` | output of `php artisan key:generate --show` (`base64:...`) |
   | `APP_URL` | `https://<your-service>.onrender.com` (Render shows the URL after creation; you can update it once known) |
   | `FRONTEND_URL` | your Vercel origin, e.g. `https://daily-routine-virid.vercel.app` (comma-separate several origins; no trailing slash). A temporary placeholder is fine until Vercel is deployed — update it afterwards and save to redeploy. |
   | `DATABASE_URL` | Neon pooled connection string including `?sslmode=require` |
   | `MAIL_FROM_ADDRESS` | verified Resend sender address |
   | `RESEND_API_KEY` | `re_...` from Resend |
   | `VAPID_SUBJECT` | `mailto:you@example.com` (or an `https://` URL you control) |
   | `VAPID_PUBLIC_KEY` | output of `php artisan webpush:vapid` |
   | `VAPID_PRIVATE_KEY` | output of `php artisan webpush:vapid` |
   | `CRON_SECRET` | 64-character random hex string |

   Fixed values already in the Blueprint: `APP_ENV=production`,
   `APP_DEBUG=false`, `LOG_CHANNEL=stderr`, `DB_CONNECTION=pgsql`,
   `MAIL_MAILER=resend`, `MAIL_FROM_NAME="Daily Routine"`,
   `REMINDER_CATCHUP_MINUTES=15`, `WEBPUSH_TTL=900`,
   `SESSION_DRIVER=cookie`, `CACHE_STORE=file`, `QUEUE_CONNECTION=sync`.
4. Deploy. The container runs `config:cache`, `route:cache`,
   `migrate --force`, then serves Laravel on `0.0.0.0:$PORT` as the
   unprivileged `www-data` user.
5. Confirm the deploy is healthy:

   ```sh
   curl https://<your-service>.onrender.com/up
   curl https://<your-service>.onrender.com/api/ping   # {"ok":true}
   ```

   If boot fails, Render's logs show the failing `artisan` step (most often a
   missing/invalid `APP_KEY` or a bad `DATABASE_URL`). Neon failures usually
   mean `sslmode=require` was dropped from the URL.

> The free service sleeps after 15 minutes without traffic (first request then
> takes about a minute). Once the Worker is running every 6 minutes it stays
> awake — see the quota note above.
>
> `autoDeploy: true` in `render.yaml` only fires on push when Render's GitHub
> integration has access to the repo. If you deploy a public repo without
> connecting GitHub in Render, trigger a deploy from the Render dashboard
> (**Manual Deploy → Deploy latest commit**) after pushing.

### 4. Deploy the PWA on Vercel

1. In Vercel: **Add New → Project**, import the same GitHub repo.
2. Set **Root Directory** to `frontend`. Framework preset: **Vite**; build
   command `npm run build`; output directory `dist` (already described by
   `frontend/vercel.json`, which also rewrites SPA routes to `index.html` and
   serves `sw.js` and `manifest.webmanifest` with `no-cache` headers).
3. Add environment variable for all environments:

   ```text
   VITE_API_BASE_URL=https://<your-service>.onrender.com/api
   ```

   (`VITE_API_BASE_URL` is baked in at build time — change it and redeploy if
   the Render URL changes.)
4. Deploy, then open `https://<your-project>.vercel.app`.
5. Go back to Render → `daily-routine-api` → Environment and set
   `FRONTEND_URL` to that exact Vercel origin (for example
   `https://daily-routine-virid.vercel.app`). Save; Render redeploys with the new
   CORS origin and password-reset link base.
6. If you attach a custom domain later, add it to `FRONTEND_URL` (comma
   separated) and redeploy Render.

### 5. Deploy the Cloudflare Worker

1. Edit `scheduler/wrangler.toml` and set `API_BASE_URL` to your Render base
   URL **without** `/api` and without a trailing slash, e.g.
   `https://daily-routine-api-p3p4.onrender.com` (the live service).
2. From `scheduler/`:

   ```sh
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put CRON_SECRET
   ```

   Paste the **same** `CRON_SECRET` you set on Render.
3. In the Cloudflare dashboard → Workers & Pages → `daily-routine-scheduler` →
   Settings → Trigger events, confirm the cron is `*/6 * * * *`.
4. Watch a run with `npx wrangler tail` (logs `Reminder dispatch finished`
   with a JSON summary such as `{ sent: 0, failed: 0, skipped: 0 }`), or call
   the endpoint by hand:

   ```sh
   curl -X POST https://<your-service>.onrender.com/api/cron/dispatch-due \
     -H "X-Cron-Secret: <your CRON_SECRET>"
   ```

   A wrong secret returns `401`. The Worker retries once (after 2 seconds) on a
   network error or 5xx; it never retries a 401 or other 4xx.

Every deploy is now complete: Render serves the API on Neon, Vercel serves the
PWA, and Cloudflare triggers reminder dispatch every six minutes.

---

## Phone notification checklist

Notifications are delivered by the browser's push service via your service
worker; they arrive with the tab closed and the app not running. Test in this
order:

1. **HTTPS only.** Use your Vercel URL (or `localhost` for local previews).
2. **Android (Chrome / Chromium-based):** open the site, register or sign in,
   and tap **Enable notifications** during onboarding (or later in
   **Settings**). Allow the browser prompt. Installing to the home screen is
   optional but recommended. Samsung/Chromium browsers show the same prompt.
3. **iPhone / iPad:** requires **iOS 16.4 or later** and **Safari**. Open the
   site in Safari → **Share → Add to Home Screen**, then open the app from the
   Home Screen icon (not from the Safari tab). Sign in, then tap **Enable
   notifications** during onboarding or in **Settings**. If the Settings panel
   says to install first, the app was opened outside the Home Screen app.
   Regular Safari tabs cannot receive Web Push on iOS.
4. **Desktop:** Chrome, Edge or Firefox on the deployed URL → sign in →
   **Settings → Enable notifications**.
5. **Immediate push test:** in **Settings**, after notifications show as
   enabled, tap **Send test notification**. It should arrive within seconds on
   the subscribed device (allow a few seconds for the push service). If it
   does not, fix this before testing reminders.
6. **Real end-of-block reminder:** create or edit a routine (for example
   23:00–23:01 today, or a block ending about seven minutes from now), make
   sure it is **Active**, includes today's weekday, and has a start time before
   its end time so saving is allowed. Do **not** mark it done. Close the tab
   and wait. The Worker runs every 6 minutes, so a block ending at 10:00 sends
   the reminder at the first run between 10:00 and about 10:06.
7. Tap the notification: it opens `/today` in the app.

Delivery rules worth knowing while testing:

- The API looks back **15 minutes** (`REMINDER_CATCHUP_MINUTES`) for end times
  that became due. That window is what absorbs the 6-minute cadence, a Render
  cold start, and one retry.
- A block's reminder is skipped if the block is marked done (for that local
  date), paused, deleted, or edited so its end time is in the past. Creating,
  editing into the past, or reactivating a block never fires an immediate
  reminder for an end time that already passed: only end times after the
  schedule change count.
- A device only receives reminders for blocks whose end time is after that
  device subscribed. Enabling notifications after a block already ended does
  not send that block's reminder.
- Times use the account timezone, taken from the browser at registration and
  kept in sync with your browser whenever you open the app somewhere new.
  Open Settings on the phone once if you travel and want the displayed
  timezone to refresh.
- Marking a block done after its reminder was sent does not un-send it; marking
  it done before the dispatch run is what cancels it.
- Aggressive Android battery savers can delay showing a push after it reaches
  the device. If test pushes work but reminders seem delayed, exempt the
  browser/PWA from battery optimization.

---

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| No "Enable notifications" button; Settings says install first | On iPhone/iPad you are not in the Home Screen app (iOS 16.4+ required), or the browser is unsupported. Add to Home Screen in Safari and open the icon. |
| Permission was denied | Reset the site permission in the browser's site settings, then reload. The app cannot re-prompt while denied. |
| Settings says notifications are not configured | `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` are missing on Render (or `backend/.env` locally). Add the keys and restart/redeploy. |
| "Send test notification" fails or subscriptions disappear | Push service rejected the subscription (often after VAPID keys changed). Re-enable notifications on the device; if keys were rotated, disable and re-enable on every device. Check Render logs for push errors. |
| Cron call returns `401` | `CRON_SECRET` on Cloudflare does not match Render. Run `npx wrangler secret put CRON_SECRET` with the exact Render value and test with `curl`. |
| Cron call returns `404` | `API_BASE_URL` in `wrangler.toml` is wrong. It must be the Render origin (no `/api` suffix, no path); the Worker appends `/api/cron/dispatch-due`. Re-run `npx wrangler deploy` after editing. |
| Browser console shows CORS errors | `FRONTEND_URL` on Render must contain the exact browser origin (`https://…`, no trailing slash). Multiple origins are comma separated. Save the env var to redeploy. |
| Password-reset email never arrives | Check `RESEND_API_KEY`, `MAIL_FROM_ADDRESS` is a Resend-verified sender, and Resend's test-mode restriction (only your own account email) until a domain is verified. Check Render logs and spam. The reset link base is `FRONTEND_URL`. |
| Render deploy fails at `config:cache` / `route:cache` / `migrate` | Read the Render deploy logs. Usual suspects: missing `APP_KEY` (must be `base64:...`), malformed `DATABASE_URL`, or Neon compute/storage limits. `php artisan migrate --force` runs on every boot. |
| Database connection or SSL errors | Use the full Neon connection string including `?sslmode=require`, and keep `DB_CONNECTION=pgsql`. Try the direct (non-`-pooler`) host if the pooled endpoint misbehaves. |
| First request after a quiet period fails or is slow | Render free instances sleep after 15 minutes without inbound traffic and need up to about a minute to wake; during boot requests can get a `502` without CORS headers. The PWA retries gateway/network failures for about a minute (keeping the form in its loading state), then shows the error. The 6-minute cron normally keeps Render awake once the Worker is deployed. |
| Reminder arrives a few minutes after the block ends | Expected on the free plan: the Worker runs every 6 minutes. Everything within 15 minutes of the end time is still delivered. See [Upgrading later](#upgrading-later) for minute-accurate timing. |
| Reminder for a block ending late at night arrives after midnight | By design: the dispatcher evaluates local dates touched by the catch-up window, so a 23:55 end is still delivered at 00:01 under yesterday's date and weekday. Tapping the notification opens today's plan. |

---

## Upgrading later

The code is cadence-agnostic. To get reminder timing within about a minute:

- **Keep Neon, pay for compute**: move the Neon project to a paid plan (so
  always-on compute stays inside the plan), then change `crons` in
  `scheduler/wrangler.toml` to `["* * * * *"]` and run `npx wrangler deploy`.
- **Or replace the Worker with a Render Cron Job** (about $1/month minimum):
  schedule `php artisan routine:dispatch-due` every minute and delete/disable
  the Cloudflare Worker. You can then keep the catch-up window or tighten it.
- **Or switch databases**: point `DATABASE_URL` at any PostgreSQL (for example
  a paid Render Postgres) and keep the rest unchanged. Do not switch back to
  Render's free Postgres — it expires after 30 days.

---

## Verification

Run everything before shipping changes:

```sh
# backend (from backend/)
php artisan test                 # 80 tests (SQLite in-memory)

# frontend (from frontend/)
npm test                         # 186 tests (12 files)
npm run typecheck
npm run build
npm run lint

# scheduler (from scheduler/)
node --test                      # 11 tests
```

Deployment checks:

- `GET https://<service>.onrender.com/up` returns 200.
- `GET https://<service>.onrender.com/api/ping` returns `{"ok":true}`.
- `POST https://<service>.onrender.com/api/cron/dispatch-due` with
  `X-Cron-Secret` returns a JSON summary (without the header it returns 401).
- Register on the Vercel URL, create a routine, and confirm it appears on
  Today and in the Routines list.
- Complete the [Phone notification checklist](#phone-notification-checklist).

No secrets belong in this repo. `.env`, `.dev.vars`, and Wrangler state are
gitignored; configure real values only in the Render, Vercel (only the public
API URL) and Cloudflare dashboards.
