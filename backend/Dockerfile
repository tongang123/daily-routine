# syntax=docker/dockerfile:1

# ---- Composer dependencies (no dev packages, no scripts yet) ----------------
FROM composer:2 AS vendor

WORKDIR /app

COPY composer.json composer.lock ./

RUN composer install \
        --no-dev \
        --no-interaction \
        --no-progress \
        --no-scripts \
        --prefer-dist \
        --optimize-autoloader

# ---- Runtime -----------------------------------------------------------------
FROM php:8.4-cli

WORKDIR /var/www/html

# Extensions the API needs in production: PostgreSQL (Neon), bcmath, zip.
# The base php:8.4-cli image already provides pdo, openssl, curl, mbstring,
# fileinfo, tokenizer, xml and zlib.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libpq-dev libzip-dev unzip ca-certificates \
    && docker-php-ext-install -j"$(nproc)" pdo_pgsql bcmath zip \
    && rm -rf /var/lib/apt/lists/*

# Application code first, then the Composer dependencies from the builder stage.
# vendor/, .env and other local-only files are excluded via .dockerignore.
COPY . .
COPY --from=vendor /app/vendor ./vendor

RUN mkdir -p \
        bootstrap/cache \
        storage/framework/cache/data \
        storage/framework/sessions \
        storage/framework/views \
        storage/logs \
    && php artisan package:discover --ansi \
    && cp docker/entrypoint.sh /usr/local/bin/entrypoint.sh \
    && chmod +x /usr/local/bin/entrypoint.sh \
    && chown -R www-data:www-data storage bootstrap/cache

# Run as the unprivileged www-data user; storage/ and bootstrap/cache/ are owned
# by it, so config:cache, route:cache and logs work on Render's ephemeral disk.
USER www-data

EXPOSE 8000

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
