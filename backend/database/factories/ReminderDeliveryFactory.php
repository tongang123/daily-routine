<?php

namespace Database\Factories;

use App\Models\PushSubscription;
use App\Models\ReminderDelivery;
use App\Models\Routine;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<ReminderDelivery>
 */
class ReminderDeliveryFactory extends Factory
{
    protected $model = ReminderDelivery::class;

    public function definition(): array
    {
        return [
            'routine_id' => Routine::factory(),
            'user_id' => User::factory(),
            'push_subscription_id' => PushSubscription::factory(),
            'occurrence_date' => now()->toDateString(),
            'scheduled_for' => now(),
            'status' => 'pending',
            'attempts' => 0,
            'last_attempt_at' => null,
            'sent_at' => null,
            'error' => null,
        ];
    }
}
