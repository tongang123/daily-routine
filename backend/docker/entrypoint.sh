#!/bin/sh
# Production entrypoint for the Daily Routine API (Render Docker web service).
set -eu

cd /var/www/html

PORT="${PORT:-8000}"

# Cache configuration and routes from the runtime environment so requests do
# not re-read env files or re-register routes every time.
php artisan config:cache
php artisan route:cache

# Apply any pending schema changes. Migrations are additive and safe to re-run
# on every boot; failures abort the boot so Render surfaces a failed deploy.
php artisan migrate --force

exec php artisan serve --host=0.0.0.0 --port="$PORT"
