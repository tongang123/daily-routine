<?php

namespace Database\Factories;

use App\Models\PushSubscription;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<PushSubscription>
 */
class PushSubscriptionFactory extends Factory
{
    protected $model = PushSubscription::class;

    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'endpoint' => 'https://push.example.test/'.Str::uuid(),
            'p256dh' => 'p256dh-'.Str::random(24),
            'auth' => 'auth-'.Str::random(16),
            'content_encoding' => 'aes128gcm',
            'user_agent' => 'DailyRoutineTest/1.0',
            'subscribed_at' => now(),
            'last_success_at' => null,
            'last_failure_at' => null,
        ];
    }
}
