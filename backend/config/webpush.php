<?php

return [
    'vapid' => [
        'subject' => env('VAPID_SUBJECT', 'mailto:you@example.com'),
        'public_key' => env('VAPID_PUBLIC_KEY', ''),
        'private_key' => env('VAPID_PRIVATE_KEY', ''),
    ],
    'ttl' => (int) env('WEBPUSH_TTL', 900),
    'catch_up_minutes' => (int) env('REMINDER_CATCHUP_MINUTES', 15),
    'cron_secret' => (string) env('CRON_SECRET', ''),
];
