<?php

namespace Database\Factories;

use App\Enums\RoutineCategory;
use App\Models\Routine;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Routine>
 */
class RoutineFactory extends Factory
{
    protected $model = Routine::class;

    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'title' => 'Study maths',
            'category' => RoutineCategory::Study,
            'notes' => null,
            'start_time' => '18:00',
            'end_time' => '19:00',
            'days_of_week' => [1, 2, 3, 4, 5, 6, 7],
            'is_active' => true,
        ];
    }

    public function inactive(): static
    {
        return $this->state(fn () => ['is_active' => false]);
    }

    public function onDays(array $days): static
    {
        return $this->state(fn () => ['days_of_week' => $days]);
    }
}
