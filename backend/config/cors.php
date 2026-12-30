<?php

$origins = array_values(array_filter(array_map(
    'trim',
    explode(',', (string) env('FRONTEND_URL', 'http://localhost:5173'))
)));

// Vercel gives every deployment and branch its own origin
// (e.g. daily-routine-git-main-<team>.vercel.app). Those aliases stay inside
// the same Vercel project/team, so allow them without listing each hash.
$originPatterns = array_values(array_filter(array_map(
    'trim',
    explode(',', (string) env(
        'FRONTEND_URL_PATTERNS',
        '/^https:\/\/daily-routine-[a-z0-9-]+-tongang123\.vercel\.app$/'
    ))
)));

return [
    'paths' => ['api/*'],
    'allowed_methods' => ['*'],
    'allowed_origins' => $origins,
    'allowed_origins_patterns' => $originPatterns,
    'allowed_headers' => ['*'],
    'exposed_headers' => [],
    'max_age' => 0,
    'supports_credentials' => false,
];
