<?php

namespace Tests\Feature\Routines;

use App\Models\Routine;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class RoutineTest extends TestCase
{
    use RefreshDatabase;

    private function auth(User $user): static
    {
        return $this->withToken($user->createToken('web')->plainTextToken);
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'title' => 'Study maths',
            'category' => 'study',
            'notes' => 'Chapter 4',
            'start_time' => '09:00',
            'end_time' => '10:00',
            'days_of_week' => [1, 3, 5],
            'is_active' => true,
        ], $overrides);
    }

    public function test_create_returns_201_with_sorted_days_and_default_active(): void
    {
        $user = User::factory()->create();

        $this->auth($user)->postJson('/api/routines', $this->payload([
            'days_of_week' => [5, 1, 3],
        ]))->assertCreated()
            ->assertJsonPath('data.title', 'Study maths')
            ->assertJsonPath('data.category', 'study')
            ->assertJsonPath('data.days_of_week', [1, 3, 5])
            ->assertJsonPath('data.is_active', true);

        $this->assertDatabaseHas('routines', ['user_id' => $user->id, 'title' => 'Study maths']);
    }

    public function test_create_without_is_active_defaults_to_active(): void
    {
        $user = User::factory()->create();
        $payload = $this->payload();
        unset($payload['is_active']);

        $this->auth($user)->postJson('/api/routines', $payload)
            ->assertCreated()
            ->assertJsonPath('data.is_active', true);
    }

    public function test_list_is_sorted_and_only_contains_own_routines(): void
    {
        $user = User::factory()->create();
        Routine::factory()->create(['user_id' => $user->id, 'title' => 'Evening', 'start_time' => '18:00', 'end_time' => '19:00']);
        Routine::factory()->create(['user_id' => $user->id, 'title' => 'Morning', 'start_time' => '08:00', 'end_time' => '09:00']);
        Routine::factory()->create(['title' => 'Someone else']);

        $this->auth($user)->getJson('/api/routines')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.title', 'Morning')
            ->assertJsonPath('data.1.title', 'Evening');
    }

    public function test_show_update_and_delete_own_routine(): void
    {
        $user = User::factory()->create();
        $routine = Routine::factory()->create(['user_id' => $user->id]);
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00'));
        $routine->update(['title' => 'Original']);
        $changedAt = $routine->fresh()->schedule_changed_at->format('Y-m-d H:i:s');

        $this->auth($user)->getJson("/api/routines/{$routine->id}")
            ->assertOk()->assertJsonPath('data.id', $routine->id);

        $this->travelTo(Carbon::parse('2026-12-28 11:00:00'));
        $this->auth($user)->putJson("/api/routines/{$routine->id}", $this->payload([
            'title' => 'Updated title',
            'start_time' => $routine->start_time,
            'end_time' => $routine->end_time,
            'days_of_week' => $routine->days_of_week,
        ]))
            ->assertOk()->assertJsonPath('data.title', 'Updated title');
        $this->assertSame($changedAt, $routine->fresh()->schedule_changed_at->format('Y-m-d H:i:s'));

        $this->auth($user)->deleteJson("/api/routines/{$routine->id}")->assertNoContent();
        $this->assertDatabaseMissing('routines', ['id' => $routine->id]);
    }

    public function test_other_users_routine_is_forbidden(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $routine = Routine::factory()->create(['user_id' => $owner->id]);

        $this->auth($other)->getJson("/api/routines/{$routine->id}")->assertForbidden();
        $this->auth($other)->putJson("/api/routines/{$routine->id}", $this->payload())->assertForbidden();
        $this->auth($other)->deleteJson("/api/routines/{$routine->id}")->assertForbidden();
    }

    public function test_validation_rejects_bad_input(): void
    {
        $user = User::factory()->create();

        $cases = [
            ['end_time' => '09:00'],
            ['end_time' => '08:00'],
            ['start_time' => '9am'],
            ['days_of_week' => []],
            ['days_of_week' => [1, 1]],
            ['days_of_week' => [0, 8]],
            ['title' => str_repeat('a', 81)],
            ['notes' => str_repeat('a', 501)],
            ['category' => 'sleep'],
        ];

        foreach ($cases as $override) {
            $this->auth($user)->postJson('/api/routines', $this->payload($override))
                ->assertUnprocessable();
        }
    }

    public function test_overlap_on_shared_weekday_is_rejected_naming_conflict(): void
    {
        $user = User::factory()->create();
        Routine::factory()->create([
            'user_id' => $user->id,
            'title' => 'Deep work',
            'start_time' => '09:30',
            'end_time' => '11:00',
            'days_of_week' => [1, 3],
        ]);

        $this->auth($user)->postJson('/api/routines', $this->payload([
            'title' => 'Study',
            'start_time' => '10:00',
            'end_time' => '11:00',
            'days_of_week' => [3, 5],
        ]))->assertUnprocessable()
            ->assertJsonValidationErrors(['schedule'])
            ->assertJsonPath('errors.schedule.0', 'This block overlaps with "Deep work" on Wednesday.');
    }

    public function test_adjacent_nonshared_and_inactive_blocks_are_allowed(): void
    {
        $user = User::factory()->create();
        Routine::factory()->create([
            'user_id' => $user->id,
            'title' => 'Existing',
            'start_time' => '09:00',
            'end_time' => '10:00',
            'days_of_week' => [1],
        ]);
        Routine::factory()->inactive()->create([
            'user_id' => $user->id,
            'title' => 'Paused',
            'start_time' => '11:00',
            'end_time' => '12:00',
            'days_of_week' => [1],
        ]);

        $this->auth($user)->postJson('/api/routines', $this->payload([
            'start_time' => '10:00', 'end_time' => '11:00', 'days_of_week' => [1],
        ]))->assertCreated();

        $this->auth($user)->postJson('/api/routines', $this->payload([
            'start_time' => '09:00', 'end_time' => '10:00', 'days_of_week' => [2],
        ]))->assertCreated();

        $this->auth($user)->postJson('/api/routines', $this->payload([
            'start_time' => '11:15', 'end_time' => '12:00', 'days_of_week' => [1], 'is_active' => false,
        ]))->assertCreated();
    }

    public function test_update_excludes_self_from_overlap_check(): void
    {
        $user = User::factory()->create();
        $routine = Routine::factory()->create([
            'user_id' => $user->id,
            'start_time' => '09:00', 'end_time' => '10:00', 'days_of_week' => [1],
        ]);

        $this->auth($user)->putJson("/api/routines/{$routine->id}", $this->payload([
            'title' => 'Renamed',
            'start_time' => '09:15', 'end_time' => '10:15', 'days_of_week' => [1],
        ]))->assertOk()->assertJsonPath('data.title', 'Renamed');
    }

    public function test_schedule_changes_via_api_advance_schedule_changed_at(): void
    {
        $user = User::factory()->create();
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00'));
        $routine = Routine::factory()->create(['user_id' => $user->id]);

        $this->travelTo(Carbon::parse('2026-12-28 11:00:00'));
        $this->auth($user)->putJson("/api/routines/{$routine->id}", $this->payload(['end_time' => '10:30']))
            ->assertOk();
        $this->assertSame('2026-12-28 11:00:00', $routine->fresh()->schedule_changed_at->format('Y-m-d H:i:s'));

        $this->travelTo(Carbon::parse('2026-12-28 12:00:00'));
        $this->auth($user)->putJson("/api/routines/{$routine->id}", $this->payload(['is_active' => false]))
            ->assertOk()->assertJsonPath('data.is_active', false);
        $this->assertSame('2026-12-28 12:00:00', $routine->fresh()->schedule_changed_at->format('Y-m-d H:i:s'));
    }
}
