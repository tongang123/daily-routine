<?php

namespace Tests\Feature\Models;

use App\Enums\RoutineCategory;
use App\Models\PushSubscription;
use App\Models\ReminderDelivery;
use App\Models\Routine;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class RoutineModelTest extends TestCase
{
    use RefreshDatabase;

    public function test_creating_a_routine_sets_schedule_changed_at(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00'));

        $routine = Routine::factory()->create();

        $this->assertSame('2026-12-28 10:00:00', $routine->schedule_changed_at->format('Y-m-d H:i:s'));
    }

    public function test_content_edits_do_not_change_schedule_changed_at(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00'));
        $routine = Routine::factory()->create();

        $this->travelTo(Carbon::parse('2026-12-28 11:00:00'));
        $routine->update(['title' => 'New title', 'notes' => 'Note', 'category' => RoutineCategory::Work]);

        $this->assertSame('2026-12-28 10:00:00', $routine->fresh()->schedule_changed_at->format('Y-m-d H:i:s'));
    }

    public function test_schedule_fields_advance_schedule_changed_at(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00'));
        $routine = Routine::factory()->create();

        $changes = [
            ['start_time' => '17:00'],
            ['end_time' => '20:00'],
            ['days_of_week' => [1, 2, 3]],
            ['is_active' => false],
        ];

        foreach ($changes as $index => $change) {
            $time = Carbon::parse('2026-12-28 11:00:00')->addMinutes($index);
            $this->travelTo($time);
            $routine->refresh()->update($change);
            $this->assertSame($time->format('Y-m-d H:i:s'), $routine->fresh()->schedule_changed_at->format('Y-m-d H:i:s'));
        }
    }

    public function test_category_casts_to_enum(): void
    {
        $routine = Routine::factory()->create(['category' => 'todo']);

        $this->assertSame(RoutineCategory::Todo, $routine->category);
        $this->assertSame('To-do', $routine->category->label());
    }

    public function test_claim_attempt_is_atomic_and_never_claims_sent_rows(): void
    {
        $routine = Routine::factory()->create();
        $subscription = PushSubscription::factory()->create(['user_id' => $routine->user_id]);
        $delivery = ReminderDelivery::factory()->create([
            'routine_id' => $routine->id,
            'user_id' => $routine->user_id,
            'push_subscription_id' => $subscription->id,
        ]);
        $now = Carbon::parse('2026-12-28 19:00:00')->toImmutable();

        $stale = ReminderDelivery::find($delivery->id);
        $this->assertTrue($delivery->claimAttempt($now));
        $this->assertSame(1, $delivery->attempts);
        $this->assertFalse($stale->claimAttempt($now));

        $delivery->update(['status' => 'sent', 'sent_at' => $now]);
        $delivery->attempts = 0;
        $this->assertFalse($delivery->claimAttempt($now));
    }

    public function test_claim_attempt_stops_after_three_attempts(): void
    {
        $delivery = ReminderDelivery::factory()->create(['attempts' => 2, 'status' => 'failed']);
        $now = now()->toImmutable();

        $this->assertTrue($delivery->claimAttempt($now));
        $this->assertFalse($delivery->claimAttempt($now));
    }

    public function test_user_relationships_expose_owned_records(): void
    {
        $routine = Routine::factory()->create();
        $user = User::find($routine->user_id);
        PushSubscription::factory()->create(['user_id' => $user->id]);

        $this->assertCount(1, $user->routines);
        $this->assertCount(1, $user->pushSubscriptions);
        $this->assertCount(0, $user->completions);
        $this->assertCount(0, $user->reminderDeliveries);
    }
}
