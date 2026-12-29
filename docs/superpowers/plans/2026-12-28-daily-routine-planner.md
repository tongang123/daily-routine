# Daily Routine Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify a $0/month daily-routine PWA (React on Vercel, Laravel 13 API on Render, Neon Postgres, Cloudflare Worker cron) that sends Web Push reminders at each routine block's end time, even when the tab/app is closed.

**Architecture:** Laravel API-only backend with Sanctum bearer auth owns routines, completions, push subscriptions, and an idempotent reminder-delivery ledger. A Cloudflare Worker cron POSTs to a secret-protected `/api/cron/dispatch-due` every six minutes (`*/6 * * * *`) so free Neon compute can scale to zero between runs; that traffic also keeps the free Render service warm (6 minutes < its 15-minute idle timeout), and Laravel sends Web Push through `minishlink/web-push`. Reminders can therefore arrive up to ~6 minutes after a block ends, always inside the 15-minute catch-up window. The React/TypeScript/Vite PWA on Vercel handles auth, Today, routines, onboarding, settings, service-worker push display, and notification subscription.

**Tech Stack:** Laravel 13, PHP 8.4 (production image; local PHP 8.3+), PHPUnit, Sanctum, `minishlink/web-push`, `resend/resend-php`; React 19 + Vite + TypeScript, React Router, TanStack Query, React Hook Form + Zod, `vite-plugin-pwa` (injectManifest) + Workbox, Vitest + React Testing Library; Cloudflare Worker (plain ESM JS, `node --test`); Neon Postgres; Vercel; Render Docker web service.

**Spec:** `docs/superpowers/specs/2026-12-28-daily-routine-planner-design.md`

## Global Constraints

- Recurring cost target: **$0/month** using free tiers only: Vercel Hobby, Render free web service, Cloudflare Worker free cron (every 6 minutes), Neon free Postgres (compute scales to zero between runs), Resend free. No Render Cron Job, no Render Postgres, no paid push service, no paid Neon plan.
- Frontend origin on Vercel; API on Render; no cookie auth. Sanctum bearer token in `localStorage` under key `daily-routine.token`, sent as `Authorization: Bearer <token>`.
- All timestamps stored/transferred in UTC ISO-8601; user wall-clock times are `HH:MM` strings in the user's IANA timezone. API JSON keys are `snake_case`.
- Categories (stored value → label): `study` → Study, `work` → Work, `todo` → To-do, `other` → Other. ISO weekdays: Monday=1 … Sunday=7.
- Users only access their own routines, completions, subscriptions, and deliveries.
- API base URL configurable in frontend via `VITE_API_BASE_URL` (includes `/api`).
- Every reminder rule in "Behaviour rules → End-of-block reminder dispatch" of the spec is mandatory, including 15-minute catch-up, the `schedule_changed_at` and `subscribed_at` rules, one reminder per routine/occurrence/subscription, local-yesterday catch-up across midnight, and 3 attempts.
- Cron secret is accepted only via `X-Cron-Secret` header, compared with `hash_equals`, never via query string. It is never shipped to the frontend.
- Copy is English. No analytics/trackers, no dark mode, no native apps, no start reminders/snooze/streaks in v1.
- Push payload keys: `title`, `body`, `url` (`/today`), `tag` (`routine-<id>-<YYYY-MM-DD>/<subscription_id>`), `icon` (`/icons/icon-192.png`), `badge` (`/badge-96.png`).
- iPhone push requires iOS 16.4+ and a Home Screen–installed PWA; Android/desktop work from the browser.
- Local toolchain on this machine: system PHP 8.2 and Composer shim are unusable for Laravel 13/push. Install portable PHP 8.4 + Composer into untracked `.tools/` and use those binaries; Node 26/npm and Git are available. Run tests locally on SQLite in-memory; production uses Neon Postgres. (Local portable PHP includes `pdo_pgsql`, so the pgsql connection config can be checked without a database server.)

## Review Focus

1. **Dispatcher retries after a push failure** — a routine end at 19:00 where the first send fails must send on the next minute (attempt 2) and never again after attempt 3; a `sent` row must always be skipped.
2. **Notification delivery around local midnight and timezone edges** — a 23:58 end for a user at UTC+7 must send when the Worker call lands at 00:03 local (yesterday's date), and must not send at the wrong UTC instant.
3. **Account/subscription ownership and endpoint transfer** — logging into user B on a browser previously subscribed as user A must stop A's reminders to that browser and must not send B a late reminder for a block that ended before B subscribed.
4. **iOS/unsupported browser notification UX** — iPhone Safari outside standalone mode must show Add-to-Home-Screen steps, not a dead Enable button; denied permission must show re-enable instructions; a missing/empty VAPID key must show a clear error rather than crashing the page.
5. **API base URL/trailing slash and empty states** — a `VITE_API_BASE_URL` ending in `/` or missing `/api`, plus a brand-new account with zero routines, must not break requests or render a blank Today page.

---

### Task 1: Workspace, toolchain, and Laravel API scaffold

**Files:**
- Create: `daily-routine/.gitignore`, `daily-routine/backend/` (Laravel 13 app), `daily-routine/backend/.env.example`, `daily-routine/backend/config/cors.php`, `daily-routine/backend/config/webpush.php`, `daily-routine/backend/tests/Feature/HealthTest.php`
- Modify: `daily-routine/backend/bootstrap/app.php`, `daily-routine/backend/phpunit.xml`, `daily-routine/backend/routes/api.php`

**Interfaces:**
- Consumes: spec config values.
- Produces: working `php artisan test`, route prefix `/api`, config keys `webpush.vapid.*`, `webpush.ttl`, `webpush.catch_up_minutes`, `webpush.cron_secret`, `app.frontend_url`.

- [ ] **Step 1: Prepare toolchain and repo.** `git init` at `daily-routine/`; install portable PHP 8.4 (with `pdo_sqlite`, `sqlite3`, `openssl`, `mbstring`, `curl`, `fileinfo`, `zip`, `bcmath`) and `composer.phar` under untracked `.tools/`; create `backend` with `composer create-project laravel/laravel backend`; run `php artisan install:api --no-interaction` (Sanctum); `composer require minishlink/web-push resend/resend-php`.
- [ ] **Step 2: Configure env/config.** `.env.example` adds `FRONTEND_URL=http://localhost:5173`, `CRON_SECRET=`, `VAPID_SUBJECT=mailto:you@example.com`, `VAPID_PUBLIC_KEY=`, `VAPID_PRIVATE_KEY=`, `REMINDER_CATCHUP_MINUTES=15`, `WEBPUSH_TTL=900`, `RESEND_API_KEY=`, plus commented `DATABASE_URL` usage. `config/webpush.php` returns `vapid` (`subject`, `public_key`, `private_key`), `ttl`, `catch_up_minutes`, `cron_secret` from env. Add `config/app.php` key `frontend_url` from `FRONTEND_URL`. `config/cors.php`: paths `['api/*']`, allowed_methods `['*']`, allowed_origins `[env('FRONTEND_URL', 'http://localhost:5173')]`, allowed_headers `['*']`, supports_credentials `false`. `phpunit.xml`: `DB_CONNECTION=sqlite`, `DB_DATABASE=:memory:`, `MAIL_MAILER=array`, `QUEUE_CONNECTION=sync`, `CACHE_STORE=array`, `SESSION_DRIVER=array`, `CRON_SECRET=test-cron-secret`.
- [ ] **Step 3: Write `tests/Feature/HealthTest.php`** asserting `GET /up` is 200, and a simple API route `/api/ping` (define in `routes/api.php` returning `['ok' => true]` with a test in the same file) is 200 JSON. Run `php artisan test` → PASS.
- [ ] **Step 4: Commit** `chore: scaffold Laravel 13 API with push and test config` (include root `.gitignore` excluding `.tools/`, `vendor/`, `node_modules/`, `.env`, build output).

---

### Task 2: Database schema, enum, models, and factories

**Files:**
- Modify: `backend/database/migrations/0001_01_01_000000_create_users_table.php` (add `timezone` string default `UTC`)
- Create migrations: `backend/database/migrations/2026_12_28_000001_create_routines_table.php`, `..._000002_create_routine_completions_table.php`, `..._000003_create_push_subscriptions_table.php`, `..._000004_create_reminder_deliveries_table.php`, `backend/app/Enums/RoutineCategory.php`, `backend/app/Models/{Routine,RoutineCompletion,PushSubscription,ReminderDelivery}.php`, `backend/database/factories/{RoutineFactory,PushSubscriptionFactory,ReminderDeliveryFactory}.php`, `backend/tests/Feature/Models/RoutineModelTest.php`
- Modify: `backend/app/Models/User.php`

**Interfaces:**
- `RoutineCategory` backed enum cases `Study='study'`, `Work='work'`, `Todo='todo'`, `Other='other'` with `label(): string`.
- Models: `User` (`HasApiTokens`, `Notifiable`; fillable `name,email,password,timezone`; relations `routines()`, `completions()`, `pushSubscriptions()`, `reminderDeliveries()`); `Routine` (fillable `title,category,notes,start_time,end_time,days_of_week,is_active,schedule_changed_at`; casts `category` enum, `days_of_week` array, `is_active` bool, `schedule_changed_at` immutable_datetime; `user()`, `completions()`); `RoutineCompletion` (`routine_id,user_id,occurrence_date,completed_at`; `occurrence_date` cast `date:Y-m-d`); `PushSubscription` (`user_id,endpoint,p256dh,auth,content_encoding,user_agent,subscribed_at,last_success_at,last_failure_at`; datetimes immutable); `ReminderDelivery` (`routine_id,user_id,push_subscription_id,occurrence_date,scheduled_for,status,attempts,last_attempt_at,sent_at,error`; `claimAttempt(CarbonImmutable $now): bool`).
- Schema columns exactly as the spec data model. Use `string('start_time', 5)`, `string('end_time', 5)`, `string('category', 16)`. Unique index names: `routine_completions_routine_date_unique`, `reminder_deliveries_occurrence_subscription_unique`.

**Steps:**
- [ ] **Step 1:** Write failing `RoutineModelTest`: creating a routine sets `schedule_changed_at`; updating only `title`/`notes`/`category` leaves it unchanged; changing each of `start_time`, `end_time`, `days_of_week`, `is_active` advances it (travel time before each update); category casts to enum; `ReminderDelivery::claimAttempt` returns true then false for the same expected attempt and never claims `sent` rows. Run to see failures.
- [ ] **Step 2:** Implement migrations, enum, models (Routine `saving` hook for `schedule_changed_at`; `claimAttempt` CAS on `attempts` + not `sent`), factories with sensible defaults (`RoutineFactory`: Study, 18:00–19:00, `[1,2,3,4,5,6,7]`, active; states `inactive()`, `onDays(array)`; `PushSubscriptionFactory`: unique fake endpoint, keys, `subscribed_at = now()`), and `RefreshDatabase` test. Run `php artisan test --filter=RoutineModelTest` → PASS.
- [ ] **Step 3: Commit** `feat: add routine, completion, push subscription and delivery schema`.

---

### Task 3: Auth and account API

**Files:**
- Create: `backend/app/Http/Controllers/Api/{AuthController,AccountController}.php`, `backend/app/Http/Requests/{RegisterRequest,LoginRequest,UpdateAccountRequest}.php`, `backend/app/Http/Resources/UserResource.php`, `backend/tests/Feature/Auth/AuthTest.php`, `backend/tests/Feature/Auth/AccountTest.php`
- Modify: `backend/routes/api.php`

**Interfaces:**
- `POST /api/register` body `{name,email,password,password_confirmation,timezone}` → 201 `{token, user}`; `POST /api/login` `{email,password}` → 200 same; `POST /api/logout` (auth) → 204; `GET /api/me` → `{user}`; `PATCH /api/me` `{name?, timezone?}` → `{user}`. `UserResource` fields: `id`, `name`, `email`, `timezone`.
- `RegisterRequest`/`LoginRequest` lowercase `email` in `prepareForValidation()`. Password rule `Password::min(8)` + `confirmed` on register. Timezone rule `Rule::in(timezone_identifiers_list())`. Auth routes throttled `throttle:10,1`.

**Steps:**
- [ ] **Step 1:** Write failing tests: register 201 returns usable token (`withToken` → `/api/me` 200) and lowercased email; duplicate email / bad timezone / short password 422; login wrong password 422 and right password 200; `/api/me` without token 401; logout revokes only current token (second device token still works); `PATCH /me` updates name and IANA timezone and rejects invalid timezone 422.
- [ ] **Step 2:** Implement requests, resource, controllers (`$user->createToken('web')->plainTextToken`, `Hash::check` or `Auth::attempt`, `currentAccessToken()->delete()`), routes. Run tests → PASS.
- [ ] **Step 3: Commit** `feat: add token auth and account endpoints`.

---

### Task 4: Password reset via Resend-compatible mail

**Files:**
- Create: `backend/app/Http/Controllers/Api/PasswordResetController.php`, `backend/app/Http/Requests/{ForgotPasswordRequest,ResetPasswordRequest}.php`, `backend/app/Notifications/ResetPasswordNotification.php`, `backend/tests/Feature/Auth/PasswordResetTest.php`
- Modify: `backend/routes/api.php`

**Interfaces:**
- `POST /api/forgot-password` `{email}` → always 200 `{message: "If that email exists, a reset link has been sent."}` (throttle 6/min). Uses `Password::sendResetLink` with closure that calls `$user->notify(new ResetPasswordNotification($token))`.
- `ResetPasswordNotification::toMail(object $notifiable): MailMessage`: action URL `rtrim(config('app.frontend_url'), '/').'/reset-password?token='.urlencode($this->token).'&email='.urlencode($notifiable->getEmailForPasswordReset())`, subject `Reset your Daily Routine password`, line about 60-minute expiry.
- `POST /api/reset-password` `{token,email,password,password_confirmation}` → 200 `{message: "Password reset."}`; resets password, deletes all user tokens, fires `PasswordReset` event; invalid token → 422 with `email` error.

**Steps:**
- [ ] **Step 1:** Write failing tests with `Notification::fake()`: known email sends `ResetPasswordNotification` with URL starting `http://localhost:5173/reset-password?token=`; unknown email returns 200 and sends nothing; reset with real broker token updates password and revokes tokens; bad token 422; mismatched confirmation 422.
- [ ] **Step 2:** Implement + register routes. Run `php artisan test --filter=PasswordResetTest` → PASS.
- [ ] **Step 3: Commit** `feat: add password reset endpoint and email notification`.

---

### Task 5: Routine CRUD and overlap validation

**Files:**
- Create: `backend/app/Http/Controllers/Api/RoutineController.php`, `backend/app/Http/Requests/RoutineRequest.php`, `backend/app/Http/Resources/RoutineResource.php`, `backend/app/Policies/RoutinePolicy.php`, `backend/app/Services/Routines/ScheduleConflict.php`, `backend/tests/Feature/Routines/RoutineTest.php`
- Modify: `backend/routes/api.php`

**Interfaces:**
- `ScheduleConflict::findConflict(int $userId, array $daysOfWeek, string $startTime, string $endTime, ?int $ignoreRoutineId = null): ?Routine` — active routines of that user, different id, shared weekday (`array_intersect`), and `start_time < newEnd && end_time > newStart` (string compare of zero-padded `HH:MM`).
- `RoutineResource`: `id`, `title`, `category` (value), `notes`, `start_time`, `end_time`, `days_of_week` (sorted ints), `is_active`, `created_at`, `updated_at`. List/show wrap in `data`; create 201; update 200; delete 204.
- `RoutineRequest` rules: `title` required string max 80; `category` required `Rule::enum(RoutineCategory::class)`; `notes` nullable string max 500; `start_time` required `date_format:H:i`; `end_time` required `date_format:H:i` + `after:start_time`; `days_of_week` required array min 1; `days_of_week.*` integer distinct between 1 and 7; `is_active` sometimes boolean. `after()` overlap check (only when base rules valid and final `is_active` is truthy) adds error key `schedule`: `This block overlaps with "<title>" on <Weekday names>.` Sort `days_of_week` before save; default `is_active` true when omitted.
- `RoutinePolicy` `view/update/delete`: `$user->id === $routine->user_id`; controllers call `Gate::authorize`.

**Steps:**
- [ ] **Step 1:** Write failing tests: create 201 with sorted days; list sorted by `start_time`; show; update; delete 204; validation cases (equal/earlier end, bad time, missing days, duplicate/out-of-range day, long title/notes, bad category); overlap on shared day 422 with conflict title and `errors.schedule`; adjacent (end == next start) allowed; non-shared weekdays allowed; inactive block ignored in conflict and excluded when new block inactive; update excludes self; each of start/end/days/is_active changes `schedule_changed_at` while title edit does not; other user's routine → 403 and omitted from list.
- [ ] **Step 2:** Implement and run `php artisan test --filter=RoutineTest` → PASS.
- [ ] **Step 3: Commit** `feat: add routine CRUD with schedule overlap validation`.

---

### Task 6: Today and completion API

**Files:**
- Create: `backend/app/Http/Controllers/Api/{TodayController,CompletionController}.php`, `backend/tests/Feature/Today/TodayTest.php`, `backend/tests/Feature/Today/CompletionTest.php`
- Modify: `backend/routes/api.php`

**Interfaces:**
- `GET /api/today` (auth) → 200:
  `{date: "YYYY-MM-DD", weekday: 1..7, timezone, server_now: "<UTC ISO Z>", blocks: [{...RoutineResource fields, starts_at, ends_at, completed_at}], completed_count, total_count}`. `starts_at`/`ends_at` are today's occurrence instants in UTC computed in the user's timezone. Only active routines scheduled today; ordered by `start_time, id`.
- `PUT /api/routines/{routine}/completions/{date}` → 200 `{routine_id, date, completed_at}` (idempotent `updateOrCreate`), `DELETE` same path → 204. Both require auth and ownership; `date` must be `YYYY-MM-DD` equal to user's local today (else 422 on `date`); routine must be active and scheduled today (else 422 on `routine`).

**Steps:**
- [ ] **Step 1:** Write failing tests (freeze time with `$this->travelTo`): UTC user at Monday 2026-12-28 10:00 sees only Monday/active blocks in order, correct `date/weekday/server_now/starts_at/ends_at/completed_at/counts`; `Asia/Phnom_Penh` user at 2026-12-28 18:00 UTC sees date 2026-12-29 (Tuesday); completion create/complete-again/undo; non-today date and not-scheduled-today 422; other user's routine 403; 401 unauthenticated.
- [ ] **Step 2:** Implement `TodayController::__invoke`, `CompletionController::store/destroy`, routes. Run Today + Completion tests → PASS.
- [ ] **Step 3: Commit** `feat: add today view and completion endpoints`.

---

### Task 7: Push subscriptions, Web Push sender, and test notification

**Files:**
- Create: `backend/app/Services/Reminders/PushSender.php` (interface), `backend/app/Services/Reminders/WebPushSender.php`, `backend/app/Exceptions/PushSubscriptionGoneException.php`, `backend/app/Http/Controllers/Api/PushSubscriptionController.php`, `backend/app/Http/Requests/{StorePushSubscriptionRequest,DeletePushSubscriptionRequest}.php`, `backend/app/Console/Commands/GenerateVapidKeys.php`, `backend/tests/Support/FakePushSender.php`, `backend/tests/Feature/Push/PushSubscriptionTest.php`, `backend/tests/Feature/Push/VapidCommandTest.php`
- Modify: `backend/app/Providers/AppServiceProvider.php`, `backend/routes/api.php`

**Interfaces:**
- `PushSender::send(PushSubscription $subscription, array $payload, int $ttl = 900): void`; throws `PushSubscriptionGoneException` for expired endpoints (404/410), other `Throwable` for failures. `WebPushSender` uses `Minishlink\WebPush\WebPush` (`sendOneNotification` with `Subscription::create([...])` including endpoint, p256dh, auth, contentEncoding), VAPID config, options `TTL`, `urgency: normal`; missing VAPID keys throws `RuntimeException('VAPID keys are not configured.')`.
- `FakePushSender` (tests): `public array $sent = []` entries `['subscription_id' => int, 'payload' => array, 'ttl' => int]`; `failFor(int $subscriptionId, Throwable $error): void`; `send()` records or throws.
- `GET /api/push/config` → `{public_key}`; `POST /api/push/subscriptions` body `{endpoint (required url max 2048), keys: {p256dh, auth}, content_encoding? in aes128gcm,aesgcm}` → 201 `{data: {id, subscribed_at}}`; same endpoint + same user re-register updates keys/UA and preserves `subscribed_at`; different user takes ownership and resets `subscribed_at = now()`. `DELETE /api/push/subscriptions` body `{endpoint}` → 204 (only caller's row). `GET /api/push/status?endpoint=` → `{device_count, current_endpoint_registered}`. `POST /api/push/test` (throttle `6,1`) → `{sent, failed, total}`, sending payload title `Daily Routine test`, body `Notifications are working on this device.`, url `/today`, tag `test-<unix_ms>`, icon/badge paths; 404/410 deletes subscription, other failure sets `last_failure_at`.
- `php artisan webpush:vapid` prints `VAPID_PUBLIC_KEY=...` and `VAPID_PRIVATE_KEY=...` (use `Minishlink\WebPush\VAPID::createVapidKeys()` or equivalent library helper).

**Steps:**
- [ ] **Step 1:** Write failing tests for all endpoints above with `FakePushSender` bound in the container; test transfer, preserved/reset `subscribed_at`, delete isolation, status count, test-send success/failure/gone, 401 when unauthenticated, config returns key from config, VAPID command output contains both keys, `WebPushSender` throws without keys.
- [ ] **Step 2:** Implement and bind `PushSender` → `WebPushSender` in `AppServiceProvider::register()`. Run Push tests → PASS.
- [ ] **Step 3: Commit** `feat: add push subscription management and web push sender`.

---

### Task 8: Reminder dispatcher, artisan command, and cron endpoint

**Files:**
- Create: `backend/app/Services/Reminders/RoutineDispatcher.php`, `backend/app/Services/Reminders/DispatchSummary.php`, `backend/app/Console/Commands/DispatchDueReminders.php`, `backend/app/Http/Controllers/Api/CronController.php`, `backend/tests/Feature/Reminders/ReminderDispatcherTest.php`, `backend/tests/Feature/Reminders/CronEndpointTest.php`
- Modify: `backend/app/Models/ReminderDelivery.php` (claim method from Task 2, confirm), `backend/routes/api.php`

**Interfaces:**
- `DispatchSummary` readonly: `__construct(public readonly int $sent, public readonly int $failed, public readonly int $skipped, public readonly int $pruned = 0)`, `toArray(): array`.
- `RoutineDispatcher::__construct(private PushSender $sender)`; `dispatch(?CarbonImmutable $now = null): DispatchSummary`. Evaluate candidate local dates `{localDate(now), localDate(now - catchUpMinutes)}` per user (dedupe). For each local date, weekday, active routines, `scheduled_for` computed in user timezone, due iff `now - catchUp <= scheduled_for <= now`, `scheduled_for > routine.schedule_changed_at`, no completion row for `(routine_id, occurrence_date)`. Per subscription: skip if `scheduled_for <= subscription.subscribed_at`; create/find delivery row; skip if `sent` or `attempts >= 3`; `claimAttempt($now)` must succeed; then send; on success mark `sent`/`sent_at`/sub `last_success_at`; `PushSubscriptionGoneException` deletes subscription; other `Throwable` marks `failed`, stores truncated error, increments sub `last_failure_at`. Increment summary counters consistently (`sent`, `failed`, `skipped`). Prune rows with `created_at < now - 30 days`, set `pruned`.
- `CronController::__invoke(Request $request, RoutineDispatcher $dispatcher): JsonResponse`: read only header `X-Cron-Secret`; expected `config('webpush.cron_secret')`; if expected empty or `! hash_equals($expected, $provided)` → 401; else return `$dispatcher->dispatch()->toArray()`.
- Command signature `routine:dispatch-due`, description `Send due routine push reminders`, calls dispatcher and prints summary. Route `POST /api/cron/dispatch-due` outside auth middleware.

**Steps:**
- [ ] **Step 1:** Write failing `ReminderDispatcherTest` with `FakePushSender`, `RefreshDatabase`, frozen time, VAPID/secret test config: (a) sends at end time with exact payload/ttl/icon/tag and marks rows; (b) not before end; (c) wrong weekday skipped; (d) timezone conversion (+7 user sends at 12:00 UTC for 19:00 local); (e) catch-up boundaries (14:59 yes, 15:01 no); (f) completed skipped; (g) paused skipped; (h) routine created after end, end edited into past, or reactivated after end → no send; title edit just before due still sends; (i) subscription created after `scheduled_for` skipped, older subscription notified, transfer resets subscribed_at; (j) repeat dispatch sends once; (k) failure then success on next minute, and no 4th attempt after 3 failures; (l) `PushSubscriptionGoneException` deletes subscription; (m) extending end after send produces no second reminder, before send uses new end; (n) cross-midnight: 23:58 end, dispatch at 00:03 local (16:03 next day? compute explicit UTC) sends for previous local date, delivery/occurrence date = previous date; (o) DST spring-forward 2026-03-08 02:30 `America/New_York` resolves to 03:30 EDT (07:30 UTC), and fall-back 2026-11-01 01:30 uses 05:30 UTC; (p) old delivery rows pruned; (q) command runs successfully.
- [ ] **Step 2:** Write failing `CronEndpointTest`: 401 for missing/wrong header, secret only in query → 401, empty configured secret → 401, correct header → 200 JSON summary and sends via fake; no Sanctum token needed.
- [ ] **Step 3:** Implement dispatcher, summary, command, controller, route, and register command (Laravel auto-discovers `app/Console/Commands`, verify with `php artisan list`). Run Reminder tests + full backend suite → PASS.
- [ ] **Step 4: Commit** `feat: add idempotent reminder dispatcher with cron endpoint`.

---

### Task 9: Frontend scaffold, design system, PWA shell, API client, auth pages

**Files:**
- Create: `frontend/` Vite React-TS app: `package.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `frontend/.env.example`, `frontend/vercel.json`, `public/logo.svg`, `public/offline` assets, `scripts/generate-icons.mjs`, generated icons under `public/icons/` plus `public/apple-touch-icon.png`, `public/badge-96.png`; `src/main.tsx`, `src/App.tsx`, `src/vite-env.d.ts`, `src/sw.ts`, `src/pwa.ts`, `src/lib/{api.ts,queryClient.ts}`, `src/types/api.ts`, `src/auth/{AuthProvider.tsx,ProtectedRoute.tsx,useAuth.ts}`, `src/components/{AppShell.tsx,Logo.tsx}`, `src/features/auth/{AuthLayout.tsx,LoginPage.tsx,RegisterPage.tsx,ForgotPasswordPage.tsx,ResetPasswordPage.tsx}`, placeholder pages for `/today`, `/routines`, `/routines/new`, `/routines/:id/edit`, `/settings`, `/onboarding`, `src/styles/{tokens.css,base.css,layout.css,auth.css,screens.css}`, `src/test/setup.ts`, `src/lib/api.test.ts`, `src/auth/AuthProvider.test.tsx`, `src/features/auth/LoginPage.test.tsx`
- Modify: root `.gitignore` for frontend build outputs.

**Interfaces:**
- Types in `src/types/api.ts`: `User`, `Routine`, `TodayBlock` (Routine + `starts_at`, `ends_at`, `completed_at`), `TodayResponse`, `PushConfig`, `PushStatus`.
- `api.ts`: `export class ApiError extends Error { status: number; errors: Record<string,string[]> }`; `export function setApiBaseUrl(url: string)` or reads `import.meta.env.VITE_API_BASE_URL`; `export function getToken()/setToken(token: string|null)`; `export async function apiFetch<T>(path: string, options: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T>` normalizes base URL (trim trailing slash, append `/api` only if config lacks it? Design: normalized as `base.replace(/\/+$/, '')` and requires `/api` in env; tests cover trailing slash), attaches bearer token from argument or storage, JSON body, sets `Accept: application/json`, throws `ApiError` from `{message, errors}` (fallback status text), fires `setUnauthorizedHandler` callback on 401 (except for `/login` and `/register` calls? controller decides via `skipAuthHandler` option).
- `AuthProvider` context: `status: 'loading'|'authenticated'|'guest'`, `user`, `login(input): Promise<void>`, `register(input): Promise<void>`, `logout(): Promise<void>`, `refreshUser(): Promise<void>`; token key `daily-routine.token`; on boot fetch `/me` if token, sync browser IANA timezone via `PATCH /me` when different; on logout call `POST /logout`, unsubscribe push (wired Task 10 via callback), clear token + query cache, navigate to `/login`. Register sends browser timezone.
- Routes in `App.tsx`: public `/login`, `/register`, `/forgot-password`, `/reset-password`; protected under `AppShell`: `/onboarding`, `/today`, `/routines`, `/routines/new`, `/routines/:id/edit`, `/settings`; `/` → redirect based on auth; `*` → `/today`. Placeholder pages for features built later.
- Design tokens: Fraunces variable (display, headings, brand) + DM Sans variable (UI) bundled via `@fontsource-variable/*`; palette cream `#F6F1E7`, paper `#FFFDF8`, ink `#1F2823`, muted ink, green accent `#2F6B4F`, study blue, work amber, todo coral/red, other plum; radius, shadows, spacing, safe-area vars. No purple gradient/SaaS look. `AppShell` mobile bottom nav (Today, Routines, Settings) + desktop side rail with logo, user initial, sign out; main content max-width 960px.
- PWA: `vite-plugin-pwa` `injectManifest` with `src/sw.ts`, `registerType: 'autoUpdate'`, manifest name `Daily Routine`, short_name `Routine`, `start_url: '/today'`, `display: 'standalone'`, theme_color `#F6F1E7`, background_color `#F6F1E7`, icons `icons/icon-192.png`, `icons/icon-512.png`, `icons/icon-maskable-512.png` plus apple-touch-icon meta; `sw.ts` precaches with Workbox (`precacheAndRoute(self.__WB_MANIFEST)`, `cleanupOutdatedCaches`, `clientsClaim`, `skipWaiting`) and navigation fallback to `index.html`; push/notification handlers arrive in Task 10. Icons generated from logo by `node scripts/generate-icons.mjs` (uses `sharp` devDependency).
- Vercel config `frontend/vercel.json`: SPA catch-all rewrite to `/index.html`; `Cache-Control: no-cache` for `/sw.js`; manifest content type.
- Tests: `apiFetch` attaches bearer token, builds URL correctly with trailing slash in base, throws ApiError with field errors, triggers unauthorized handler; AuthProvider restores session, clears invalid token; LoginPage renders errors and calls login on submit.

**Steps:**
- [ ] **Step 1:** Scaffold Vite app, install deps (`react-router-dom`, `@tanstack/react-query`, `react-hook-form`, `zod`, `@hookform/resolvers`, `lucide-react`, `@fontsource-variable/fraunces`, `@fontsource-variable/dm-sans`; dev: `vite-plugin-pwa`, `workbox-core`, `workbox-precaching`, `workbox-routing`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `sharp`), add scripts `dev`, `build` (`tsc -b && vite build`), `preview`, `test` (`vitest run`), `typecheck` (`tsc -b --noEmit` or `tsc -p tsconfig.app.json --noEmit`), `icons`.
- [ ] **Step 2:** Write failing tests (api, AuthProvider, LoginPage); implement tokens/CSS, api, auth provider, routes, auth pages, AppShell, PWA config/sw/icons. Run `npm test` and `npm run build` → PASS.
- [ ] **Step 3:** Start backend (`php artisan serve`) + frontend (`npm run dev`), set backend `.env` `FRONTEND_URL=http://localhost:5173`; manually register/login in browser and confirm refresh keeps session. Commit `feat: scaffold React PWA with auth and design system`.

---

### Task 10: Push enablement, onboarding, settings, and service-worker handlers

**Files:**
- Create: `frontend/src/lib/{push.ts,time.ts}`, `frontend/src/features/push/{pushApi.ts,usePush.ts}`, `frontend/src/features/settings/SettingsPage.tsx`, `frontend/src/features/onboarding/OnboardingPage.tsx`, `frontend/src/styles/settings.css`, `frontend/src/features/push/push.test.ts`, `frontend/src/features/settings/SettingsPage.test.tsx`, `frontend/src/lib/time.test.ts`
- Modify: `frontend/src/sw.ts`, `frontend/src/components/AppShell.tsx` (if needed), `frontend/src/pwa.ts`, `frontend/src/App.tsx`, `frontend/src/auth/AuthProvider.tsx` (logout unsubscribes), `frontend/src/styles/*`

**Interfaces:**
- `src/lib/time.ts`: `formatDuration(ms: number): string` (≥1h `"1h 05m"`, ≥1m `"12m"`, else `"45s"`); `formatTimeRange(start: string, end: string): string`; `localDateInTz(tz: string, date?: Date): string`; `nextReminderAt(days: number[], endTime: string, tz: string, now?: Date): Date | null`; `formatDateTime(date: Date, tz: string): string`; `formatDayDate(date: Date, tz: string): string`; `weekdayOrder` helpers.
- `src/lib/push.ts`: `detectPushEnvironment(): { kind: 'ready' | 'ios-install-required' | 'ios-version-unsupported' | 'unsupported' | 'insecure'; platform: 'ios' | 'android' | 'desktop' }` (use feature detection; iPhone/iPad detection via UA + maxTouchPoints; standalone via `matchMedia('(display-mode: standalone)')` or `navigator.standalone`); `urlBase64ToUint8Array(value: string): Uint8Array`; `getRegistration(): Promise<ServiceWorkerRegistration | null>`; `subscribeThisBrowser(publicKey: string): Promise<PushSubscriptionJSON>` (register `/sw.js` if needed, `Notification.requestPermission()`, `pushManager.subscribe({userVisibleOnly:true, applicationServerKey})`, return `toJSON()`); `unsubscribeThisBrowser(): Promise<string | null>`; constants `PUSH_SYNC_MESSAGE = 'daily-routine:push'`.
- `pushApi.ts`: `getPushConfig()`, `registerSubscription(json: PushSubscriptionJSON)`, `deleteSubscription(endpoint)`, `getPushStatus(endpoint?)`, `sendTestPush()`.
- `usePush()` context/hook (wrap provider around protected app): state `{ environment, permission, subscribed, deviceCount, publicKeyMissing, loading }`; on mount and when authenticated: detect env, fetch config/status, if permission granted re-register current subscription (heals rotation); `enable(): Promise<void>` requests permission/subscribes/registers, handles denied (set message); `disable(): Promise<void>` unsubscribes locally + server; `sendTest(): Promise<{sent,failed,total}>`; `refresh()`. Logout path unsubscribes + deletes server row if subscribed. Provide `PushProvider` in `App.tsx` inside AuthProvider.
- Service worker `src/sw.ts`: `push` event reads `event.data.json()` and `showNotification(payload.title, { body, icon, badge, tag, data: { url }, renotify: true })`, then broadcasts `{type: PUSH_SYNC_MESSAGE}` to window clients; `notificationclick` closes notification, focuses existing window and navigates to `payload.url` or opens it. `src/pwa.ts` calls `registerSW({ immediate: true })` and listens for `message` with `PUSH_SYNC_MESSAGE` to invalidate `['today']` via a custom window event (`window.dispatchEvent(new CustomEvent('routine:push'))`) that Today view listens for.
- `SettingsPage`: profile card (name, email, timezone, sign out), notifications card showing environment-specific UI: ready+default → Enable button; granting → loading; granted+subscribed → "Notifications are on for this device", device count, Send test notification, Disable on this device; denied → instructions to re-enable in browser/site settings; `ios-install-required` → numbered Home Screen steps; `ios-version-unsupported` → explain iOS 16.4+; unsupported/insecure → explanation; publicKeyMissing → error notice. Test result shown as toast/inline message.
- `OnboardingPage`: welcome heading using name, checklist cards: Enable notifications (reuses same notification panel component extracted from Settings, e.g., `NotificationPanel.tsx`), create first routine (link `/routines/new`), "Go to Today" button.
- `time.test.ts` tests `formatDuration`, `nextReminderAt` (UTC, `Asia/Phnom_Penh`, wrap to next weekday, no matching days → null, same-day end passed → next occurrence). `push.test.ts` tests `detectPushEnvironment` with mocked UA/matchMedia and `urlBase64ToUint8Array`. `SettingsPage.test.tsx` tests each environment state rendering and Send test button calling API.

**Steps:**
- [ ] **Step 1:** Write failing helper tests + environment detection tests; implement `time.ts` and `push.ts`.
- [ ] **Step 2:** Write failing tests for Settings states; implement pushApi/usePush/PushProvider/SW handlers/NotificationPanel/SettingsPage/OnboardingPage; wire routes and providers. Run `npm test` + `npm run build` → PASS.
- [ ] **Step 3:** Commit `feat: add web push enablement, onboarding and settings`.

---

### Task 11: Today screen

**Files:**
- Create: `frontend/src/features/today/{TodayPage.tsx,useToday.ts,today.ts,NowCard.tsx,BlockRow.tsx,ProgressRing.tsx}`, `frontend/src/styles/today.css`, `frontend/src/features/today/today.test.ts`, `frontend/src/features/today/TodayPage.test.tsx`
- Modify: `frontend/src/App.tsx` (replace placeholder), `frontend/src/styles/*`

**Interfaces:**
- `today.ts`: `type BlockStatus = 'upcoming' | 'now' | 'ended'`; `blockStatus(block: TodayBlock, nowMs: number): BlockStatus` (`nowMs < Date.parse(starts_at)` upcoming; `< ends_at` now; else ended); `useServerNow(serverNowIso: string | undefined): number` in `useToday.ts` (tracks offset `Date.parse(serverNow) - Date.now()` and ticks every second); `sortBlocks(blocks)` by start; `greetingFor(hour: number): string` (`Good morning` <12, `Good afternoon` <18, else `Good evening`); `nextBlock(blocks, nowMs): TodayBlock | null` (first upcoming).
- `useToday.ts`: `useToday()` (`useQuery(['today'])`, refetchInterval 60_000, refetchOnWindowFocus true), `useToggleCompletion()` mutation with optimistic cache update (PUT if not completed, DELETE if completed) and rollback + invalidate on error; types.
- `TodayPage`: header `Good <part>, <firstName>` + formatted local date; `NotificationBanner` (when this device not subscribed and env allows enabling → link to `/settings#notifications`; if ios-install-required → link `/settings#notifications` with "Add to Home Screen to get reminders"); progress card (`ProgressRing` + `completed_count of total_count done`); `NowCard` when a `now` block exists (title, category, ends-at time, `formatDuration(remainingMs)` remaining; if none show "Nothing scheduled right now" + next block time); `Up next` line/card when `nextBlock` exists; section "Today's plan" with `BlockRow` for every block (time range, title, category chip, notes, status badge "Now"/"Upcoming"/"Ended", done toggle with `aria-pressed`, optimistic pending state). Empty state: illustration-free warm card "Your day is clear" + CTA "Add your first routine" → `/routines/new`. Loading skeleton; error card with Retry. `useEffect` refetch when `localDateInTz(user.timezone, new Date(nowMs)) !== data.date`; `useEffect` listens for `routine:push` window event and invalidates `['today']`.
- CSS: timeline with colored category dot/bar, current block elevated card with accent border, paper feel, mobile-first, reduced-motion.

**Steps:**
- [ ] **Step 1:** Write failing `today.test.ts` (status boundaries, nextBlock, greeting, sort) and `TodayPage.test.tsx` with QueryClientProvider + mocked `apiFetch` (or mocked hooks) and frozen system time: renders blocks and marks current; done toggle calls PUT/DELETE and updates count; empty state CTA; error state retry; notification banner visible when push not subscribed, hidden when subscribed.
- [ ] **Step 2:** Implement components/CSS/hooks, replace placeholder route. Run `npm test` + `npm run build` → PASS.
- [ ] **Step 3:** Commit `feat: build Today view with live countdown and completion toggles`.

---

### Task 12: Routines list and routine editor

**Files:**
- Create: `frontend/src/features/routines/{RoutinesPage.tsx,RoutineFormPage.tsx,RoutineForm.tsx,useRoutines.ts,routineForm.ts}`, `frontend/src/styles/routines.css`, `frontend/src/features/routines/routineForm.test.ts`, `frontend/src/features/routines/RoutinesPage.test.tsx`, `frontend/src/features/routines/RoutineFormPage.test.tsx`
- Modify: `frontend/src/App.tsx` (replace placeholders)

**Interfaces:**
- `routineForm.ts`: Zod schema `routineSchema` fields `title` (trim, 1–80), `category` enum, `notes` (max 500, optional), `start_time` (`HH:MM`), `end_time` (`HH:MM`), `days_of_week` array of ints 1–7 min 1, `is_active` boolean; `refine` end > start message `End time must be after start time.`; `type RoutineFormValues`; defaults `{category:'study', start_time:'09:00', end_time:'10:00', days_of_week:[1,2,3,4,5,6,7], is_active:true, notes:''}`; helpers `applyDayPreset(days, preset: 'everyday'|'weekdays'|'weekends')`, `toPayload(values)` (trim notes, empty → null, sorted days), `toFormValues(routine)`.
- `useRoutines.ts`: `useRoutines()` (`['routines']`), `useRoutine(id)`, `useCreateRoutine()`, `useUpdateRoutine()`, `useDeleteRoutine()` — mutations invalidate `['routines']`, `['today']`, and on update/delete refetch; errors surfaced to forms.
- `RoutinesPage`: header + "Add routine" CTA; loading/error/empty states; Active and Paused sections (`is_active`), sorted start time; each row shows time range, title, category chip, days summary (`Every day`, `Weekdays`, `Weekends`, `Mon, Wed, Fri` helper `formatDays`), edit link (`/routines/:id/edit`) and pause/resume + delete with confirmation dialog (native `<dialog>` or accessible custom confirm). Deleting/saving shows pending state.
- `RoutineForm`: category segmented chips (Study/Work/To-do/Other), title, start/end native time inputs, weekday pills toggles with aria-pressed, preset buttons ("Every day", "Weekdays", "Weekends"), notes textarea with counter, active switch, live next-reminder preview using `nextReminderAt(values.days_of_week, values.end_time, user.timezone)` → `Next reminder: Tue, 29 Dec, 10:00` (or "Paused" when inactive; "—" when no days), Save button + Cancel, server error mapping (`errors.schedule` etc., top form alert + field errors), disable while saving.
- `RoutineFormPage`: uses `useParams`; create vs edit; loads existing routine for edit and maps to form values; on success navigate `/routines`; 404 state with back link; delete button on edit.
- Tests: `routineSchema` valid/invalid (end <= start, empty days, title required); `formatDays`; `RoutinesPage` empty state, active/paused grouping, pause/resume calls API, delete confirm calls API; `RoutineFormPage` validation error rendering, successful create payload, edit loads values and PUTs, server `schedule` error displayed.

**Steps:**
- [ ] **Step 1:** Write failing `routineForm.test.ts`; implement schema/helpers.
- [ ] **Step 2:** Write failing page tests; implement hooks, RoutinesPage, RoutineForm/Page; replace placeholder routes. Run `npm test` + `npm run build` → PASS.
- [ ] **Step 3:** Commit `feat: add routines list and editor`.

---

### Task 13: Cloudflare Worker cron scheduler

**Files:**
- Create: `scheduler/wrangler.toml`, `scheduler/package.json`, `scheduler/src/index.js`, `scheduler/test/index.test.js`, `scheduler/.dev.vars.example`, `scheduler/README.md`

**Interfaces:**
- `wrangler.toml`: `name = "daily-routine-scheduler"`, `main = "src/index.js"`, `compatibility_date = "2026-12-01"`, `[triggers] crons = ["*/6 * * * *"]` (every six minutes so free Neon compute can scale to zero between runs and stay within its 100 CU-hour monthly cap; the 15-minute catch-up window still gets at least two runs per due reminder); variables `API_BASE_URL` as non-secret var placeholder/docs, `CRON_SECRET` as secret (document `npx wrangler secret put CRON_SECRET`, `API_BASE_URL`).
- `src/index.js` ESM: `export async function runScheduler(env, fetchImpl = fetch, sleep = (ms) => new Promise(r => setTimeout(r, ms))): Promise<{ ok: boolean, status?: number, summary?: unknown, error?: string }>` — POST `${API_BASE_URL.replace(/\/+$/, '')}/api/cron/dispatch-due` with headers `X-Cron-Secret`, `Accept: application/json`; on network error or status ≥500 retry once after 2000 ms with a fresh request; on 401 log error and return `{ok:false,status:401,error:'Invalid CRON_SECRET'}` with no retry; on 2xx parse JSON summary, log it, return `{ok:true,status,summary}`; other 4xx log and no retry. If `API_BASE_URL` or `CRON_SECRET` missing, return `{ok:false,error:'Missing configuration'}` without calling fetch. Default export `{ async scheduled(controller, env, ctx) { ctx.waitUntil(runScheduler(env)); } }` (or await directly).
- `test/index.test.js` using `node:test` + `node:assert/strict`: success call with correct URL/header/body and summary; 500 then 200 retries and succeeds; network throw then 200 retries; 401 no retry and returns error; missing env no fetch; base URL trailing slash normalized. No external deps.

**Steps:**
- [ ] **Step 1:** Write failing tests and run `node --test` (fails: module missing).
- [ ] **Step 2:** Implement Worker, config, README; `node --test` → PASS.
- [ ] **Step 3:** Commit `feat: add Cloudflare Worker reminder scheduler`.

---

### Task 14: Deployment files, documentation, and end-to-end verification

**Files:**
- Create: `backend/Dockerfile`, `backend/docker/entrypoint.sh`, `backend/.dockerignore`, `render.yaml`, `README.md`, `vercel` steps in README
- Modify: `frontend/.env.example`, `.gitignore`, maybe `backend/.env.example`

**Interfaces:**
- `backend/Dockerfile` (build context `backend/`): composer stage installs no-dev dependencies from lock file; runtime `php:8.4-cli` with `pdo_pgsql`, `bcmath`, `zip`, `unzip` and required libs; copies app + vendor; non-root-safe storage permissions; entrypoint script runs `php artisan config:cache`, `php artisan route:cache`, `php artisan migrate --force`, then `php artisan serve --host=0.0.0.0 --port="${PORT:-8000}"`. (No `.env` baked in; Render env vars supply config. Use `php artisan package:discover` if needed when installing with `--no-scripts`.)
- `render.yaml`: one free Docker web service `daily-routine-api` (region `singapore` or nearest; `plan: free`, `dockerfilePath: ./backend/Dockerfile`, `dockerContext: ./backend`, `healthCheckPath: /up`) with env vars: `APP_NAME=Daily Routine`, `APP_ENV=production`, `APP_DEBUG=false`, `APP_KEY` (`sync:false`), `APP_URL` (`sync:false`), `FRONTEND_URL` (`sync:false`), `LOG_CHANNEL=stderr`, `DB_CONNECTION=pgsql`, `DATABASE_URL` (`sync:false`), `MAIL_MAILER=resend`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME`, `RESEND_API_KEY` (`sync:false`), `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY` (`sync:false`), `VAPID_PRIVATE_KEY` (`sync:false`), `CRON_SECRET` (`sync:false`), `REMINDER_CATCHUP_MINUTES=15`, `WEBPUSH_TTL=900`, `SESSION_DRIVER=cookie`, `CACHE_STORE=file`, `QUEUE_CONNECTION=sync`. No cron job or database entries.
- `README.md`: overview + architecture diagram; requirements; local setup (backend with portable PHP/Composer or local PHP 8.3+, SQLite, `php artisan serve`; frontend `npm install`, `npm run dev`; worker tests); how to generate VAPID keys (`php artisan webpush:vapid`) and random `CRON_SECRET`; Neon project creation (create a project, copy the pooled connection string with `?sslmode=require` into `DATABASE_URL`; Neon Free includes 100 CU-hours compute and 0.5 GB storage per project — confirm current limits in the Neon console); Render Blueprint deploy + fill `sync:false` env vars; Vercel import with Root Directory `frontend`, env `VITE_API_BASE_URL=https://<render-service>.onrender.com/api`, deploy; Cloudflare Worker deploy (`cd scheduler && npm install` or `npx wrangler deploy`, set `API_BASE_URL` and `CRON_SECRET`, confirm Cron Trigger every six minutes, test via `curl -X POST .../api/cron/dispatch-due -H "X-Cron-Secret: ..."` and Cloudflare logs); Resend setup (verify sender/domain, set `MAIL_FROM_ADDRESS`); iPhone/Android notification test checklist and free-tier caveats (Render 750h; Neon 100 CU-hours/month, compute scales to zero after 5 minutes idle, 0.5 GB storage; reminders arrive up to ~6 minutes late; Resend limits); upgrade path to Render Cron ($1/mo), a paid Neon plan with `crons = ["* * * * *"]`, or paid Render Postgres; troubleshooting (push permission, VAPID mismatch, CORS, cold start, 401 from cron, Neon SSL).
- Verification: backend `php artisan test` all green; `npm test` + `npm run build` in frontend all green; `node --test` in scheduler passes; validate `render.yaml` YAML parse and `vercel.json` JSON parse; run local production-like smoke: start API, build/preview frontend, register/login/create routine, hit today, POST cron endpoint with secret using a near-future end time and fake/test push (or real VAPID if available), confirm delivery rows/logs; if CLIs/accounts are authenticated, deploy and run real phone test; otherwise record that deployment awaits user account authorization.

**Steps:**
- [ ] **Step 1:** Add backend Dockerfile/entrypoint/render.yaml + README; verify JSON/YAML and entrypoint script syntax (`bash -n backend/docker/entrypoint.sh` if bash available); run backend tests.
- [ ] **Step 2:** Run all backend/frontend/scheduler test suites and builds; fix anything failing. Check no secrets are committed (`git status`, grep for `re_`, private key markers, real tokens).
- [ ] **Step 3:** Commit `chore: add deployment configuration and documentation`.
- [ ] **Step 4:** Attempt/perform deployment if authenticated; otherwise report exact remaining user actions and do not claim the app is hosted.

---

## Plan self-review notes

- Spec coverage: all sections mapped — auth/account (Task 3), password reset (Task 4), routines/overlap (Task 5), Today/completion (Task 6), push subscriptions/test (Task 7), dispatcher + midnight/DST/retry/cron auth/rules (Task 8), PWA/design/auth (Task 9), onboarding/notifications/iOS states/service worker (Task 10), Today UI (Task 11), Routines UI (Task 12), Worker cron (Task 13), Docker/Render/Vercel/README/user verification (Task 14).
- Database decision (revised at the user's request): production uses **Neon Free Postgres** via `DATABASE_URL`. Because Neon Free's 100 CU-hour cap cannot support a minute-by-minute dispatcher for 30 days (continuous 0.25 CU compute ≈ 182.5 CU-hours/month), the Cloudflare Worker runs every six minutes (`*/6 * * * *`) instead of every minute; Neon compute then scales to zero between runs and stays far inside the cap. Trade-off: reminders can arrive up to ~6 minutes after a block ends, always within the 15-minute catch-up window. The scheduler code is cadence-agnostic; changing `crons` to `"* * * * *"` gives minute-accurate timing on a paid Neon plan or an always-on database.
- Execution note: the user's "go" authorized immediate planning and building; native execution in this session is used to avoid another handoff delay. Actual external hosting still requires the user's accounts/authorization.
