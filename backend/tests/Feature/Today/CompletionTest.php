<?php

namespace Tests\Feature\Today;

use App\Models\Routine;
use App\Models\RoutineCompletion;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class CompletionTest extends TestCase
{
    use RefreshDatabase;

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function setupUserAndRoutine(array $routine = []): array
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $user = User::factory()->create(['timezone' => 'UTC']);
        $routine = Routine::factory()->create(array_merge([
            'user_id' => $user->id,
            'start_time' => '09:00',
            'end_time' => '10:00',
            'days_of_week' => [1],
        ], $routine));
        $token = $user->createToken('web')->plainTextToken;

        return [$user, $routine, $token];
    }

    public function test_mark_done_is_idempotent_and_undo_deletes(): void
    {
        [$user, $routine, $token] = $this->setupUserAndRoutine();

        $this->withToken($token)
            ->putJson("/api/routines/{$routine->id}/completions/2026-12-28")
            ->assertOk()
            ->assertJsonPath('routine_id', $routine->id)
            ->assertJsonPath('date', '2026-12-28')
            ->assertJsonPath('completed_at', '2026-12-28T10:00:00.000000Z');

        $this->withToken($token)
            ->putJson("/api/routines/{$routine->id}/completions/2026-12-28")
            ->assertOk();

        $this->assertSame(1, RoutineCompletion::where('routine_id', $routine->id)->count());

        $this->withToken($token)
            ->deleteJson("/api/routines/{$routine->id}/completions/2026-12-28")
            ->assertNoContent();

        $this->assertSame(0, RoutineCompletion::where('routine_id', $routine->id)->count());
    }

    public function test_non_today_date_is_rejected(): void
    {
        [, $routine, $token] = $this->setupUserAndRoutine();

        $this->withToken($token)
            ->putJson("/api/routines/{$routine->id}/completions/2026-12-27")
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['date']);

        $this->withToken($token)
            ->deleteJson("/api/routines/{$routine->id}/completions/not-a-date")
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['date']);
    }

    public function test_routine_not_scheduled_today_or_inactive_is_rejected(): void
    {
        [$user, $tuesdayRoutine, $token] = $this->setupUserAndRoutine(['days_of_week' => [2]]);
        $pausedRoutine = Routine::factory()->inactive()->create([
            'user_id' => $user->id,
            'days_of_week' => [1],
        ]);

        $this->withToken($token)
            ->putJson("/api/routines/{$tuesdayRoutine->id}/completions/2026-12-28")
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['routine']);

        $this->withToken($token)
            ->putJson("/api/routines/{$pausedRoutine->id}/completions/2026-12-28")
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['routine']);
    }

    public function test_other_users_routine_is_forbidden_and_guests_are_unauthorized(): void
    {
        [$owner, $routine] = $this->setupUserAndRoutine();
        $other = User::factory()->create();

        $this->withToken($other->createToken('web')->plainTextToken)
            ->putJson("/api/routines/{$routine->id}/completions/2026-12-28")
            ->assertForbidden();

        $this->app['auth']->forgetGuards();
        $this->withHeaders(['Authorization' => ''])
            ->putJson("/api/routines/{$routine->id}/completions/2026-12-28")
            ->assertUnauthorized();
    }
}
