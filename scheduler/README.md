# Daily Routine scheduler

A tiny Cloudflare Worker that wakes the Laravel API on a schedule so due
reminders get dispatched even when nobody has the app open. It has no
dependencies and no database of its own.

## What it does

Every six minutes (`*/6 * * * *`, configured in `wrangler.toml`) Cloudflare
runs `scheduled()` in `src/index.js`. The Worker sends:

```
POST {API_BASE_URL}/api/cron/dispatch-due
X-Cron-Secret: {CRON_SECRET}
Accept: application/json
```

- On a 2xx response it logs the JSON summary (sent / failed / skipped counts).
- On a network error or 5xx it waits 2 seconds and retries once.
- On a 401 (wrong secret) or other 4xx it logs the error and does not retry.
- If `API_BASE_URL` or `CRON_SECRET` is missing it logs and does nothing.
- The secret is never logged.

### Why every six minutes, not every minute?

The database is Neon Free Postgres. Neon Free has a 100 CU-hour monthly compute
cap and scales compute to zero after 5 minutes idle. A once-a-minute cron would
keep the 0.25 CU compute awake around the clock (~182.5 CU-hours/month) and hit
the cap mid-month. At six-minute spacing Neon suspends between runs, using only
a few CU-hours per month (at worst ~60 CU-hours even if every run kept compute
active for a full minute).

Six minutes is still less than the 15-minute idle timeout of the Render free web
service, so the API stays warm. And because the API looks back 15 minutes for
due reminders, reminders are delivered reliably — just up to about six minutes
after a block ends instead of within one minute.

If you later move to a paid Neon plan (or any always-on database) and want
minute-accurate reminders, change `crons` in `wrangler.toml` to `["* * * * *"]`
and redeploy. The Worker code is cadence-agnostic.

## Files

- `wrangler.toml` — Worker name, entry point, cron trigger, non-secret vars.
- `src/index.js` — `runScheduler()` plus the default `scheduled` handler.
- `test/index.test.js` — `node --test` suite (no network access).
- `.dev.vars.example` — template for local `wrangler dev` variables.

## Test

Requires Node 20+ (uses the built-in `fetch`/`Response` and `node:test`).

```sh
cd scheduler
node --test
```

or `npm test`.

## Run locally against the Laravel API

1. Start the API on `http://127.0.0.1:8000` with a `CRON_SECRET` in
   `backend/.env` (for example `local-dev-cron-secret-change-me`).
2. Copy `.dev.vars.example` to `.dev.vars` and use the same secret.
3. Run `npx wrangler dev --test-scheduled`, then trigger the scheduled handler:

```sh
curl "http://localhost:8787/__scheduled?cron=*/6+*+*+*+*"
```

`.dev.vars` is gitignored; never commit real secrets.

## Deploy

1. Ensure the API is deployed and you know its base URL (no trailing `/api`),
   e.g. `https://daily-routine-api-p3p4.onrender.com`.
2. Set `API_BASE_URL` in `wrangler.toml` (or in the Cloudflare dashboard under
   the Worker's Variables) and log in with `npx wrangler login`.
3. From `scheduler/`:

   ```sh
   npx wrangler deploy
   npx wrangler secret put CRON_SECRET
   ```

   Paste the same long random value as `CRON_SECRET` on Render.
4. In the Cloudflare dashboard, open the Worker → Settings → Trigger events and
   confirm the cron trigger is `*/6 * * * *`.
5. Watch a run with `npx wrangler tail`; a healthy run logs
   `Reminder dispatch finished` with a summary such as
   `{ sent: 0, failed: 0, skipped: 0 }`.

You can also test the endpoint by hand:

```sh
curl -X POST https://<your-render-service>.onrender.com/api/cron/dispatch-due \
  -H "X-Cron-Secret: <your CRON_SECRET>"
```

The free Cloudflare plan covers this Worker and its cron trigger.
