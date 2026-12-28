<?php

namespace Tests\Feature\Today;

use App\Models\Routine;
use App\Models\RoutineCompletion;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class TodayTest extends TestCase
{
    use RefreshDatabase;

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_today_returns_sorted_blocks_for_utc_user(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $user = User::factory()->create(['timezone' => 'UTC']);

        $morning = Routine::factory()->create([
            'user_id' => $user->id, 'title' => 'Morning study',
            'start_time' => '09:00', 'end_time' => '10:00', 'days_of_week' => [1],
        ]);
        $later = Routine::factory()->create([
            'user_id' => $user->id, 'title' => 'Late work',
            'start_time' => '11:00', 'end_time' => '12:00', 'days_of_week' => [1, 2],
        ]);
        Routine::factory()->inactive()->create([
            'user_id' => $user->id, 'title' => 'Paused', 'days_of_week' => [1],
        ]);
        Routine::factory()->create([
            'user_id' => $user->id, 'title' => 'Tuesday only', 'days_of_week' => [2],
        ]);
        RoutineCompletion::create([
            'routine_id' => $morning->id,
            'user_id' => $user->id,
            'occurrence_date' => '2026-12-28',
            'completed_at' => Carbon::parse('2026-12-28 09:45:00', 'UTC'),
        ]);

        $this->withToken($user->createToken('web')->plainTextToken)
            ->getJson('/api/today')
            ->assertOk()
            ->assertJsonPath('date', '2026-12-28')
            ->assertJsonPath('weekday', 1)
            ->assertJsonPath('timezone', 'UTC')
            ->assertJsonPath('server_now', '2026-12-28T10:00:00.000000Z')
            ->assertJsonCount(2, 'blocks')
            ->assertJsonPath('blocks.0.id', $morning->id)
            ->assertJsonPath('blocks.0.starts_at', '2026-12-28T09:00:00.000000Z')
            ->assertJsonPath('blocks.0.ends_at', '2026-12-28T10:00:00.000000Z')
            ->assertJsonPath('blocks.0.completed_at', '2026-12-28T09:45:00.000000Z')
            ->assertJsonPath('blocks.1.id', $later->id)
            ->assertJsonPath('blocks.1.completed_at', null)
            ->assertJsonPath('completed_count', 1)
            ->assertJsonPath('total_count', 2);
    }

    public function test_today_uses_user_timezone_for_date_and_instants(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 18:00:00', 'UTC'));
        $user = User::factory()->create(['timezone' => 'Asia/Phnom_Penh']);
        $routine = Routine::factory()->create([
            'user_id' => $user->id, 'title' => 'Evening study',
            'start_time' => '18:00', 'end_time' => '19:00', 'days_of_week' => [2],
        ]);

        $this->withToken($user->createToken('web')->plainTextToken)
            ->getJson('/api/today')
            ->assertOk()
            ->assertJsonPath('date', '2026-12-29')
            ->assertJsonPath('weekday', 2)
            ->assertJsonPath('timezone', 'Asia/Phnom_Penh')
            ->assertJsonPath('blocks.0.id', $routine->id)
            ->assertJsonPath('blocks.0.starts_at', '2026-12-29T11:00:00.000000Z')
            ->assertJsonPath('blocks.0.ends_at', '2026-12-29T12:00:00.000000Z');
    }

    public function test_today_requires_authentication(): void
    {
        $this->getJson('/api/today')->assertUnauthorized();
    }
}
