<?php

namespace App\Services\Reminders;

use App\Models\PushSubscription;

interface PushSender
{
    public function send(PushSubscription $subscription, array $payload, int $ttl = 900): void;
}
