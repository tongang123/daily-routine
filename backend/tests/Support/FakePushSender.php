<?php

namespace Tests\Support;

use App\Exceptions\PushSubscriptionGoneException;
use App\Models\PushSubscription;
use App\Services\Reminders\PushSender;
use RuntimeException;
use Throwable;

class FakePushSender implements PushSender
{
    /** @var array<int, array{subscription_id: int, payload: array, ttl: int}> */
    public array $sent = [];

    /** @var array<int, array<int, Throwable>> */
    private array $failures = [];

    public function failFor(int $subscriptionId, Throwable $error): void
    {
        $this->failures[$subscriptionId][] = $error;
    }

    public function send(PushSubscription $subscription, array $payload, int $ttl = 900): void
    {
        if (! empty($this->failures[$subscription->id])) {
            throw array_shift($this->failures[$subscription->id]);
        }

        $this->sent[] = [
            'subscription_id' => $subscription->id,
            'payload' => $payload,
            'ttl' => $ttl,
        ];
    }

    public function failAlwaysFor(int $subscriptionId, string $message = 'Push failed'): void
    {
        $this->failFor($subscriptionId, new RuntimeException($message));
        $this->failFor($subscriptionId, new RuntimeException($message));
        $this->failFor($subscriptionId, new RuntimeException($message));
    }
}
