# Daily Routine Planner — Design

Date: 2026-12-28

## Intent and why

Build a personal daily-routine web app where someone schedules blocks for study,
work, and to-dos. When a block's time runs out, the app sends a notification to
their phone even if the browser tab is closed, so the routine keeps them on track
without needing the site open.

The user chose the stack: Laravel backend, React frontend, frontend hosted on
Vercel, backend hosted on Render. They chose real push notifications over the
"only while the tab is open" option.

## What "done" looks like

A person can:

1. Create an account, then install/open the app on their phone and enable
   notifications.
2. Add routine blocks such as "Study maths" (Study, 18:00–19:00, Mon–Fri) or
   "Review inbox" (To-do, 09:00–09:15, every day).
3. Open the app and see today's blocks in order, what is happening now, what is
   next, and how much time remains.
4. Lock the phone, close the tab, or close the installed app, and still receive a
   notification within about a minute of a block's end time.
5. Tap the notification to open the Today view; mark blocks done and see progress.
6. Edit, pause, or delete a block and have future reminders follow the change.

## Goals

- Reliable end-of-block push notifications when the site is closed.
- Simple setup for non-technical users on Android and iPhone.
- Fast, pleasant daily use on a phone; usable on desktop.
- Private per-user data with normal password security.
- Deployable through Vercel and Render with documented, reproducible steps,
  targeting $0/month using free tiers (no paid Render services required).

## Non-goals for v1

- Native App Store / Play Store apps, SMS, email, or WhatsApp reminders.
- Start-time reminders, snooze, custom sounds, calendar sync, or streaks.
- One-off tasks with specific dates; routines repeat on chosen weekdays.
- Shared routines, teams, social features, or an admin panel.
- Offline editing or offline data sync. The app shell may load offline, but data
  requires a connection.
- Multiple languages, dark theme, email verification, or social sign-in.

## Approaches considered

### Notification delivery (decided with the user)

- **In-tab only**: browser Notification API while the site is open. Rejected:
  does not alert when the tab is closed, which the user explicitly needs.
- **Web Push to an installed PWA (chosen)**: standard Web Push with VAPID keys
  and a service worker. Android and desktop browsers receive notifications after
  permission; iPhone/iPad require iOS 16.4+ and adding the site to the Home
  Screen, then enabling notifications from inside that installed app. No Apple
  Developer account is needed.

Other push routes (Firebase Cloud Messaging SDK, OneSignal, native apps) add an
extra vendor/SDK or app-store work without improving on standard Web Push for
this use case. The server uses `minishlink/web-push` to send directly to each
browser's push endpoint.

### When reminders are evaluated

- **Client-side timers**: free, but fail when the tab/app is closed. Rejected.
- **Render Cron Job every minute running a Laravel command**: robust and
  independent of web-service sleep, but Render charges about $1/month minimum
  per cron job. The user chose to stay at $0, so this is not the default.
- **Free external scheduler calling a secret-protected Laravel endpoint
  (chosen)**: a Cloudflare Worker Cron Trigger (`*/6 * * * *`, every six
  minutes) POSTs to `/api/cron/dispatch-due` with a shared secret. Six-minute
  spacing is what keeps the database free: per the user's request the production
  datastore is **Neon Free Postgres** (100 CU-hours/month, minimum 0.25 CU,
  scale-to-zero after 5 minutes idle). A once-a-minute dispatcher would keep
  Neon compute awake around the clock — about 182.5 CU-hours at 0.25 CU — and
  exhaust the cap mid-month, pausing reminders until the next cycle. With a run
  every six minutes, Neon compute suspends between runs and stays far inside
  the cap (roughly a few CU-hours/month, or at most ~60 CU-hours even under a
  deliberately pessimistic one-active-minute-per-run estimate). Trade-off:
  reminders can arrive up to ~6 minutes after a block ends. Every reminder still
  lands inside the 15-minute catch-up window, and at least two scheduled runs
  fall within that window, so delivery is reliable rather than instant. Setting
  `crons = ["* * * * *"]` in `wrangler.toml` restores minute-accurate timing if
  Neon compute is upgraded (Neon Launch) or another always-on database is used.
  The request traffic also keeps the Render free web service from idling down
  after 15 minutes (6 < 15), so the service runs almost continuously, using
  roughly 730–744 of Render's 750 free instance hours per month; if Render
  suspends the service, reminders stop until the next month. A
  sleeping/restarting service can cold-start and make the first call late, but
  the 15-minute catch-up window and the next run absorb that. This is acceptable
  for the user's personal use and keeps recurring cost at $0.

### Frontend shape

Vite + React + TypeScript single-page PWA, built to static files and served by
Vercel. Next.js is unnecessary because there is no SEO-critical server-rendered
content and the backend is Laravel. A React Router SPA with a Vercel rewrite is
the simplest fit.

### Backend shape

Laravel 13 API-only application (no Blade UI; PHP 8.3+ locally, PHP 8.4 in the
production image) using Sanctum bearer tokens and PostgreSQL. Bearer tokens in
`localStorage` avoid third-party-cookie problems between the Vercel frontend and
Render API, and work in an iOS Home Screen app. No queue worker is required: the
scheduler endpoint sends pushes inline, which is appropriate at personal-app
volume. Production PostgreSQL is a free Neon database (user's choice); Render's
free Postgres expires after 30 days and is not used. The API accepts the Neon
connection string through `DATABASE_URL` (falling back from `DB_URL`), with
`sslmode=require` carried in the URL.

## Architecture

```
Phone / desktop browser (installed PWA or tab)
        │  HTTPS JSON API (Bearer token)
        ▼
React PWA on Vercel  ──────────────►  Laravel API on Render Web Service (free)
                                             │
Cloudflare Worker cron (every 6 min) ───────┤
  POST /api/cron/dispatch-due                ├──► Neon Postgres (free)
  with X-Cron-Secret                         │
                                             └──► Browser push services
                                                      (FCM / Mozilla / Apple / Windows)
                                                             │
                                                             ▼
                                                    Service worker shows notification
```

The Cloudflare Worker request is what wakes and keeps the Render web service
warm; it runs the same dispatcher as `php artisan routine:dispatch-due`, which
stays available as a local command and as an optional upgrade path to a Render
Cron Job.

Repository layout (monorepo):

```
daily-routine/
  backend/      Laravel API, tests, Dockerfile, scheduler command + endpoint
  frontend/     Vite + React + TypeScript PWA, tests
  scheduler/    Cloudflare Worker cron trigger (wrangler config + tiny script)
  render.yaml   Render Blueprint: free web service + env group
  docs/         Design, plan, deployment notes
  README.md     Local setup, deployment, phone notification test steps
```

## Data model

All timestamps are stored in UTC. User-entered times are wall-clock times in the
user's timezone.

- **users**: `id`, `name`, `email` (unique, lowercased), `password` (hashed),
  `timezone` (IANA name, validated against PHP's timezone list), timestamps.
- **routines**: `id`, `user_id` (cascade), `title` (1–80 chars), `category`
  (`study`, `work`, `todo`, `other`), `notes` (nullable, ≤500 chars),
  `start_time` (`HH:MM`), `end_time` (`HH:MM`, must be later than `start_time`),
  `days_of_week` (JSON array of unique ISO weekdays, Monday=1 … Sunday=7, at
  least one), `is_active` (default true), `schedule_changed_at` (UTC; set at
  creation and updated only when `start_time`, `end_time`, `days_of_week`, or
  `is_active` changes — not for title/category/notes edits), timestamps. Index
  on (`user_id`, `is_active`).
- **routine_completions**: `id`, `routine_id` (cascade), `user_id` (cascade),
  `occurrence_date` (date in the user's timezone), `completed_at`; unique
  (`routine_id`, `occurrence_date`). Marking done again is idempotent; deleting
  the row undoes it.
- **push_subscriptions**: `id`, `user_id` (cascade), `endpoint` (text, unique),
  `p256dh`, `auth`, `content_encoding` (default `aes128gcm`), `user_agent`
  (nullable), `subscribed_at` (when the current user subscribed this device;
  reset on endpoint transfer, preserved when the same user re-registers),
  `last_success_at`, `last_failure_at`, timestamps. One user may have many
  devices. A browser endpoint belongs to at most one user; registering an
  endpoint already owned by another user transfers it to the current user.
- **reminder_deliveries**: `id`, `routine_id` (cascade), `user_id` (cascade),
  `push_subscription_id` (cascade), `occurrence_date`, `scheduled_for` (UTC),
  `status` (`pending`, `sent`, `failed`), `attempts`, `last_attempt_at`,
  `sent_at`, `error` (nullable text); unique (`routine_id`, `occurrence_date`,
  `push_subscription_id`). This is the idempotency and retry ledger. Rows older
  than 30 days are pruned by the scheduler command.

## Behaviour rules

### Auth and account

- Email/password registration and login; logout revokes the current token.
- Login and password-reset endpoints are rate-limited. Validation errors are
  returned as standard Laravel 422 JSON.
- Password reset uses Laravel's password broker and an HTTP email API (Resend in
  production; log mailer locally). Render blocks common SMTP ports, so SMTP is
  not used in production. There is no email verification in v1.
- On signup and on every app boot, the frontend sends the browser's IANA timezone
  to the API (`PATCH /api/me` if it changed). Changing timezone changes how all
  future reminders are interpreted; stored completions and delivery history keep
  their original dates.
- Every routine, completion, subscription, and delivery is scoped to its owner.
  Policies/owner checks return 404 or 403 for other users' resources.

### Routine blocks

- Categories: Study, Work, To-do, Other (display labels; stored lowercase).
- Blocks follow the same-day rule: end time must be later than start time;
  overnight blocks are out of scope.
- Active blocks may not overlap on any shared weekday; adjacent blocks are
  allowed. Overlap is rejected with a 422 naming the conflicting block.
- Editing a block's schedule affects future evaluations immediately. Pausing or
  deleting a block prevents its future notifications.
- All active blocks are sorted by start time for display.

### Today view and completion

- `/api/today` returns the user's local date, timezone, server "now" in UTC, and
  today's active blocks in start-time order with completion state.
- Client computes each block's state (Upcoming, Now, Ended) and countdown from
  the server-time offset, ticking locally. It refetches on focus, after
  mutations, when a push message arrives, and when the local day rolls over.
- A block can be marked done or undone for today's local occurrence date.
  Marking done before its end time suppresses that occurrence's end reminder.
  UI status is independent of notification delivery: an ended block is "Ended",
  and separately shows done or not done.
- Progress shows completed blocks out of today's total.

### End-of-block reminder dispatch

The dispatcher is implemented as a service with two entry points that share the
same logic:

- `php artisan routine:dispatch-due` for local use and an optional later upgrade
  to a Render Cron Job.
- `POST /api/cron/dispatch-due` (no user auth; requires header `X-Cron-Secret`
  matching `CRON_SECRET`, compared with `hash_equals`; 401 otherwise). The
  Cloudflare Worker calls this every six minutes (see "When reminders are
  evaluated" for why not every minute; the 15-minute catch-up window absorbs
  the gap). It returns a small JSON summary (counts of sent/failed/skipped)
  and must finish quickly.

Both are idempotent and safe to run twice or concurrently. The run evaluates
every local calendar date touched by the catch-up window for a user (normally
just today; around local midnight it is yesterday and today), so a block ending
at 23:55 is still delivered or retried at 00:05 under yesterday's date, weekday,
completion, and delivery rows. Notification `url` stays `/today`; tapping it
after midnight simply opens the new day's Today view.

For each active routine whose weekday matches each candidate local date:

1. Compute `scheduled_for` = that candidate local date + `end_time` in the
   user's timezone, converted to UTC. Use Carbon with the IANA timezone. On DST
   transition days, a nonexistent local time resolves to the next valid instant
   and an ambiguous time uses the first occurrence; this is accepted edge
   behaviour.
2. It is due when `now - catch-up window <= scheduled_for <= now`. The catch-up
   window is 15 minutes by default (`REMINDER_CATCHUP_MINUTES`), so a delayed
   cron run does not lose the reminder, but a long outage does not spam stale
   ones. It must also satisfy `scheduled_for > routine.schedule_changed_at` so
   creating, editing into the past, or reactivating a block never fires an
   immediate reminder for an end time that has already passed today.
3. Skip the occurrence if a `routine_completions` row exists for that user,
   routine, and local date.
4. For each push subscription of that user, only consider it when
   `scheduled_for > push_subscription.subscribed_at`; a device that enables
   notifications after a block already ended does not receive that late
   reminder. Create/find the unique delivery row. Send only when status is
   `pending` or retryable `failed` with fewer than 3 attempts. Claim the row
   atomically before sending so concurrent runs cannot double-send.
5. Send a Web Push message with a short TTL (15 minutes), `urgency: normal`, and
   JSON payload `{ title, body, url, tag, icon, badge }`. Title is
   `Time's up: <title>`; body is `<Category> block finished.` or a similarly short
   line; `url` is `/today`; `tag` is `routine-<id>-<occurrence_date>/<subscription_id>`
   so the same delivery replaces itself rather than stacking.
6. On success, mark `sent`, set `sent_at`, and update subscription
   `last_success_at`. On HTTP 404/410, delete the subscription (delivery row
   cascades). On other failures, record the error, increment attempts, update
   `last_failure_at`, and leave it eligible for retry on the next minute while
   inside the catch-up window. Outbound push requests use a short timeout (about
   10 seconds) so one slow push service cannot stall the whole request.
7. Delete delivery rows older than 30 days.

Late reminders beyond the catch-up window are intentionally dropped. A normal
run delivers within roughly one minute of the end time. Push services may queue
the message for offline devices up to the 15-minute TTL.

Scheduler reliability: the Cloudflare Worker runs on the free plan with a
one-minute cron trigger, calls `API_BASE_URL/api/cron/dispatch-due` with the
shared secret, and retries once after a short pause on network/5xx failure. A
Render restart can cold-start the service and delay or fail that minute's call;
the next minute's call catches up, and the dispatcher's catch-up window still
delivers the reminder. The Worker treats 401 as a misconfiguration and logs it;
it does not retry auth failures.

There is one end reminder per routine occurrence per device. If a reminder was
already sent and the user later extends today's end time, no second reminder is
sent for that same occurrence; the Today view simply shows the new end time.

### Push subscription lifecycle

- VAPID keys are generated once. Public key is exposed through
  `GET /api/push/config`; private key and subject (`mailto:` or HTTPS URL) live
  only in Render environment variables.
- Enabling notifications is always triggered by a direct tap (required on iOS):
  check support and permission state, request permission, register the service
  worker, call `pushManager.subscribe` with the VAPID public key, then POST the
  subscription to the API.
- The frontend re-registers the current browser subscription after login and on
  each app boot when permission is granted, which heals rotated or missing
  subscriptions. Logging out on a shared device unsubscribes that browser from
  push and deletes the server row.
- On iOS, the app detects "Safari on iPhone/iPad and not in standalone mode" and
  shows step-by-step "Share → Add to Home Screen → open the icon → Enable
  notifications" guidance instead of a button that cannot work. iOS 16.4+ is
  required. Android/desktop show the normal Enable button and can offer install
  when the browser fires `beforeinstallprompt`.
- Settings shows: notification state for this device (enabled, permission
  denied with re-enable instructions, unsupported browser, or not installed on
  iOS), number of subscribed devices for the account, Enable/Disable buttons,
  and "Send test notification" (server sends to the current user's
  subscriptions; response reports how many succeeded).
- The service worker handles `push` (show notification, including when the app is
  focused) and `notificationclick` (focus an existing app window and navigate to
  `/today`, or open one). Foreground pages show an in-app toast/banner when the
  service worker reports a push, so an open Today view visibly reacts even if
  the OS hides the banner. Push never forces a custom sound; OS notification
  sounds apply. No API responses are cached.

## API outline

All routes are under `/api`, JSON only, authenticated by Sanctum bearer token
unless noted.

- `POST /register`, `POST /login` (public); `POST /logout`; `GET /me`;
  `PATCH /me` (name, timezone); `POST /forgot-password`,
  `POST /reset-password` (public).
- `GET /routines` (all, ordered), `POST /routines`, `GET /routines/{routine}`,
  `PUT /routines/{routine}`, `DELETE /routines/{routine}`.
- `GET /today`; `PUT /routines/{routine}/completions/{date}`,
  `DELETE /routines/{routine}/completions/{date}` (date must be the user's local
  today).
- `GET /push/config` (public: VAPID public key); `POST /push/subscriptions`
  (upsert current browser endpoint); `DELETE /push/subscriptions` (by endpoint);
  `GET /push/status` (current user's subscription count and whether a given
  endpoint is registered); `POST /push/test`.
- `POST /cron/dispatch-due` (no user auth; `X-Cron-Secret` header required;
  called only by the Cloudflare Worker).
- Laravel's `/up` health endpoint stays available for Render.

## Screens and experience

Direction: a calm, warm paper-planner feel rather than a generic dashboard —
cream/off-white surfaces, deep ink text, one accent per category (study, work,
to-do, other), a strong display typeface for headings, clean sans for UI,
generous spacing, and a timeline that feels like a day on paper. No purple
gradient SaaS look, no stock photos. Fonts are self-hosted/bundled for offline
PWA use.

- **Welcome / Login / Register**: short promise ("Plan your day. We'll tell you
  when time's up."), one clear form, link to password reset. After sign-up, go
  to onboarding.
- **Onboarding checklist**: notifications step with platform-aware instructions
  and Enable button, plus "Create your first routine". Can be skipped; the Today
  banner keeps reminding until enabled.
- **Today** (home): local date, greeting, progress ring/count, a "Now" card with
  live time remaining, "Up next", and the day's timeline. Each block shows time
  range, title, category chip, notes if any, status, and a done toggle. Empty
  state invites adding the first block. Banner when this device has no active
  push subscription. Header actions: add block, open settings.
- **Routines**: all blocks grouped with active/paused sections, add button, edit
  and delete with confirmation.
- **Routine editor**: title, category picker, start/end time, weekday pills with
  Every day / Weekdays / Weekends shortcuts, notes, active toggle, and a plain
  "Next reminder: …" preview. Client and server validation errors shown inline.
- **Settings**: account details, timezone display, notification panel described
  above, sign out.
- **Navigation**: mobile bottom tab bar (Today, Routines, Settings) with safe-area
  insets; desktop sidebar or top nav. Auth/onboarding screens are standalone.
- **Quality bar**: usable at 360 px wide, 44 px minimum touch targets, visible
  keyboard focus, semantic labels, WCAG AA contrast, reduced-motion respected.
  All async actions have loading and error states; optimistic done toggle rolls
  back on failure.

## Testing and verification

Backend (Pest or PHPUnit feature tests, SQLite in-memory or test Postgres):

- Auth, rate limiting, ownership isolation, validation, overlap rule, days,
  times, and completion toggle.
- Push endpoints: config, subscription upsert/transfer, unsubscribe, status,
  test send.
- Dispatcher with a fake push sender and frozen time: due at end time, weekday
  filtering, timezone conversion, DST edge, catch-up boundary, inactive/deleted
  routines, already completed, pre-creation occurrence and post-subscription
  rules, edit/extend/re-activate edge cases, idempotent repeat run, retry limit,
  subscription pruning on 404/410, cleanup.
- Cron endpoint: 401 for missing/wrong/query-string secret, 200 and correct
  summary with header secret, shares dispatcher behaviour with the artisan
  command. Cloudflare Worker logic can be checked with a small unit test or
  `wrangler dev --test-scheduled` (success, retry on 5xx, no retry on 401).

Frontend (Vitest + React Testing Library where practical):

- Pure helpers for block state, countdown, server-time offset, time formatting,
  next-reminder preview, overlap hints, and push capability detection.
- Routine form validation, Today states (empty, upcoming/now/ended, done toggle,
  notification banner), and notification state rendering with mocked APIs.

Manual device verification (documented in README; cannot be automated):

1. Deploy production HTTPS URLs; enable notifications on the test phone; send a
   test notification.
2. Create a block ending in 2–3 minutes; close the tab/app and lock the phone;
   confirm the notification arrives on time with the right title and opens
   Today.
3. Repeat with the Today tab open and confirm the in-app update/toast.
4. Mark a block done before it ends and confirm no reminder.
5. Cover iPhone (Add to Home Screen, iOS 16.4+), Android Chrome, and desktop
   Chrome.

## Hosting and operations

- **Vercel**: project rooted at `frontend/`, Vite build, output `dist/`. Env:
  `VITE_API_BASE_URL=https://<render-service>.onrender.com/api`. SPA fallback
  rewrite to `index.html`; `sw.js` served with `Cache-Control: no-cache` (plus
  correct manifest MIME); HTTPS is automatic. Preview deployments are not
  supported for push because each origin has its own service worker and
  subscription; production URL is the supported PWA origin.
- **Render free web service**: Dockerized Laravel API (PHP 8.4 with pdo_pgsql,
  gmp/bcmath for web-push performance, mbstring, openssl, curl, etc.), built
  from `backend/`. Runs migrations and config caching at start/deploy; serves on
  `$PORT`; health check `/up`. Env includes `APP_KEY`, `APP_ENV=production`,
  `APP_DEBUG=false`, `APP_URL`, `FRONTEND_URL`, `DATABASE_URL`,
  `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`, mail
  settings, and `REMINDER_CATCHUP_MINUTES=15`. CORS allows only the configured
  frontend origin(s). Free-plan facts: it sleeps after 15 minutes without
  inbound traffic and takes about a minute to wake; the workspace has 750 free
  instance hours per calendar month, and exceeding them suspends free services
  until the next month. The Worker's six-minute calls normally keep this one
  service awake around the clock.
- **Cloudflare Worker** (`scheduler/`): free-plan Cron Trigger `*/6 * * * *`
  (every six minutes, chosen so Neon compute can scale to zero between runs and
  stay inside the free CU-hour cap; see "When reminders are evaluated").
  Wrangler config plus a tiny script that POSTs to
  `API_BASE_URL/api/cron/dispatch-due` with `X-Cron-Secret`, waits for the
  response, logs non-2xx summaries, and retries once on network/5xx failure.
  `API_BASE_URL` and `CRON_SECRET` are Worker secrets/variables, not in git.
  Deploy through Wrangler CLI or the Cloudflare dashboard; no paid plan needed.
- **Neon Postgres**: production datastore on Neon's free plan (user's request;
  100 CU-hours of compute and 0.5 GB storage per project at the time of
  writing — confirm current limits in the Neon console), connected over SSL via
  `DATABASE_URL` using Neon's pooled connection string (`?sslmode=require`).
  It does not expire after 30 days like Render's free Postgres. Neon's free
  compute scales to zero after 5 minutes idle; the six-minute Worker cadence
  lets that happen, keeping usage far below the 100 CU-hour cap (a one-minute
  cadence would keep compute awake 24/7 and exceed it). Schema is created by
  Laravel migrations when the API deploys. Not part of `render.yaml`; the
  project is created in Neon and its connection string is pasted into Render's
  `DATABASE_URL` env var. The app depends only on `DATABASE_URL`, so another
  Postgres (for example paid Render Postgres or a paid Neon plan with
  `crons = ["* * * * *"]`) can replace it later by changing env vars.
- **No Render Cron Job or Render Postgres** in the default setup. Upgrade path:
  add a Render Cron Job running `php artisan routine:dispatch-due` (about $1/mo
  minimum) and disable the Cloudflare Worker; optionally move Neon to a paid
  plan for minute-accurate reminders, or swap in paid Render Postgres.
- Provide `render.yaml` for the API, `wrangler.toml` for the Worker, and a README
  checklist for all dashboards. Actual deployment requires the user's GitHub,
  Vercel, Render, Cloudflare, Neon, and email-provider accounts/authorization.
  If CLIs are already authenticated in this environment we deploy directly;
  otherwise we deliver the repo and exact steps, and the user performs the
  account connections.

## Security and privacy

- Passwords hashed with Laravel's default secure hashing; tokens sent only over
  HTTPS, stored in `localStorage`, revoked on logout, and never placed in URLs.
- CORS restricted to the frontend origin; no cookie auth, so no cross-site CSRF
  surface on the API. Rate limits on login, registration, password reset, and
  test notifications. Mass assignment guarded via Form Requests/Resources.
- Push payloads contain only routine title/category and generic text; notifications
  appear on lock screens by nature of the feature.
- VAPID private key, APP_KEY, DATABASE_URL, email key, and CRON_SECRET live in
  Render env vars; the Worker's `CRON_SECRET` lives as a Cloudflare secret, never
  in the repo. `.env.example` files document names only.
- The cron endpoint accepts the secret only in the `X-Cron-Secret` header, never
  in a URL/query string, compares it in constant time, and is not usable from
  the browser. Rotating the secret means updating both Render and Cloudflare.
  The cron endpoint is outside the CORS-allowed browser surface.
- No analytics or third-party trackers in v1.

## Deployment prerequisites and cost expectations

- Accounts (all free tiers): GitHub (or another Git host Render/Vercel can
  read), Vercel Hobby, Render (free web service), Cloudflare (free Worker cron
  trigger), Neon (free Postgres), Resend (free tier, password reset email), plus
  a sender address/domain for Resend. Six services in total; the extra three
  beyond Vercel/Render are the trade-off for $0/month.
- Ongoing cost: $0/month if usage stays within each provider's free limits
  (subject to their current terms). No Render Cron Job ($1/mo minimum) and no
  Render Postgres in the default setup, so no payment method should be needed.
  The main risks are Render's 750-hour free instance limit (the warm service uses
  almost all of it, leaving only a small buffer), Neon's 100 CU-hour compute
  cap (the six-minute Worker cadence keeps usage far below it, at the cost of
  reminders arriving up to ~6 minutes after a block ends), and any future
  free-tier quota changes at Cloudflare, Neon, or Resend.
- Setup requires generating VAPID keys, a long random `CRON_SECRET`, a Neon
  database URL, and a Resend key. HTTPS endpoints from Vercel and Render are
  mandatory for service workers and push.

## Left to the builder

- Exact visual tokens, component breakdown, and library choices for data
  fetching/forms (e.g., TanStack Query, React Hook Form, Zod) that fit the
  screens and behaviour above.
- Dockerfile details, Render Blueprint syntax, Worker retry delay/summary
  parsing, and the concrete Vercel rewrite and header config.
- Retry claim SQL and any implementation detail not fixed by the rules above.
- Choice of Pest vs PHPUnit and exact test organization.

