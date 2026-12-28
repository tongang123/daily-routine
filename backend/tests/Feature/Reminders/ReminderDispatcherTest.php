<?php

namespace Tests\Feature\Reminders;

use App\Exceptions\PushSubscriptionGoneException;
use App\Models\PushSubscription;
use App\Models\ReminderDelivery;
use App\Models\Routine;
use App\Models\RoutineCompletion;
use App\Models\User;
use App\Services\Reminders\DispatchSummary;
use App\Services\Reminders\PushSender;
use App\Services\Reminders\RoutineDispatcher;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\Support\FakePushSender;
use Tests\TestCase;

class ReminderDispatcherTest extends TestCase
{
    use RefreshDatabase;

    private FakePushSender $sender;

    protected function setUp(): void
    {
        parent::setUp();
        $this->sender = new FakePushSender;
        $this->app->instance(PushSender::class, $this->sender);
        config()->set('webpush.catch_up_minutes', 15);
        config()->set('webpush.ttl', 900);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function dispatchAt(string $utc): DispatchSummary
    {
        return $this->app->make(RoutineDispatcher::class)
            ->dispatch(CarbonImmutable::parse($utc, 'UTC'));
    }

    private function at(string $utc): void
    {
        $this->travelTo(Carbon::parse($utc, 'UTC'));
    }

    private function routine(User $user, array $overrides = []): Routine
    {
        return Routine::factory()->create(array_merge([
            'user_id' => $user->id,
            'title' => 'Study maths',
            'category' => 'study',
            'start_time' => '18:00',
            'end_time' => '19:00',
            'days_of_week' => [1],
            'is_active' => true,
        ], $overrides));
    }

    private function subscription(User $user): PushSubscription
    {
        return PushSubscription::factory()->create(['user_id' => $user->id, 'subscribed_at' => now()]);
    }

    private function standardSetup(): array
    {
        $this->at('2026-12-28 10:00:00');
        $user = User::factory()->create(['timezone' => 'UTC']);
        $routine = $this->routine($user);
        $this->at('2026-12-28 10:05:00');
        $subscription = $this->subscription($user);

        return [$user, $routine, $subscription];
    }

    public function test_sends_at_end_time_with_exact_payload_and_marks_rows(): void
    {
        [$user, $routine, $subscription] = $this->standardSetup();

        $summary = $this->dispatchAt('2026-12-28 19:00:00');

        $this->assertSame(['sent' => 1, 'failed' => 0, 'skipped' => 0, 'pruned' => 0], $summary->toArray());
        $this->assertCount(1, $this->sender->sent);
        $sent = $this->sender->sent[0];
        $this->assertSame($subscription->id, $sent['subscription_id']);
        $this->assertSame(900, $sent['ttl']);
        $this->assertSame([
            'title' => "Time's up: Study maths",
            'body' => 'Study block finished.',
            'url' => '/today',
            'tag' => "routine-{$routine->id}-2026-12-28/{$subscription->id}",
            'icon' => '/icons/icon-192.png',
            'badge' => '/badge-96.png',
        ], $sent['payload']);

        $delivery = ReminderDelivery::sole();
        $this->assertSame('sent', $delivery->status);
        $this->assertSame(1, $delivery->attempts);
        $this->assertSame('2026-12-28 19:00:00', $delivery->scheduled_for->format('Y-m-d H:i:s'));
        $this->assertSame('2026-12-28 19:00:00', $delivery->sent_at->format('Y-m-d H:i:s'));
        $this->assertNull($delivery->error);
        $this->assertSame('2026-12-28 19:00:00', $subscription->fresh()->last_success_at->format('Y-m-d H:i:s'));
    }

    public function test_does_not_send_before_end_time(): void
    {
        $this->standardSetup();

        $summary = $this->dispatchAt('2026-12-28 18:59:59');

        $this->assertSame(0, $summary->sent);
        $this->assertCount(0, $this->sender->sent);
        $this->assertSame(0, ReminderDelivery::count());
    }

    public function test_wrong_weekday_is_not_sent(): void
    {
        $this->standardSetup();
        Routine::query()->update(['days_of_week' => json_encode([2])]);

        $summary = $this->dispatchAt('2026-12-28 19:00:00');

        $this->assertSame(0, $summary->sent);
        $this->assertCount(0, $this->sender->sent);
    }

    public function test_timezone_conversion_sends_at_local_end_time(): void
    {
        $this->at('2026-12-28 00:00:00');
        $user = User::factory()->create(['timezone' => 'Asia/Phnom_Penh']);
        $routine = $this->routine($user, ['days_of_week' => [1]]);
        $this->at('2026-12-28 00:05:00');
        $this->subscription($user);

        $this->assertSame(0, $this->dispatchAt('2026-12-28 11:59:00')->sent);

        $summary = $this->dispatchAt('2026-12-28 12:00:00');

        $this->assertSame(1, $summary->sent);
        $this->assertSame("routine-{$routine->id}-2026-12-28/".PushSubscription::sole()->id, $this->sender->sent[0]['payload']['tag']);
    }

    public function test_catch_up_sends_within_window(): void
    {
        $this->standardSetup();

        $this->assertSame(1, $this->dispatchAt('2026-12-28 19:14:59')->sent);
    }

    public function test_catch_up_includes_exact_window_start(): void
    {
        $this->standardSetup();

        $this->assertSame(1, $this->dispatchAt('2026-12-28 19:15:00')->sent);
    }

    public function test_catch_up_excludes_just_after_window(): void
    {
        $this->standardSetup();

        $summary = $this->dispatchAt('2026-12-28 19:15:01');

        $this->assertSame(0, $summary->sent);
        $this->assertCount(0, $this->sender->sent);
    }

    public function test_completed_occurrence_is_skipped(): void
    {
        [$user, $routine] = $this->standardSetup();
        RoutineCompletion::create([
            'routine_id' => $routine->id,
            'user_id' => $user->id,
            'occurrence_date' => '2026-12-28',
            'completed_at' => Carbon::parse('2026-12-28 18:30:00', 'UTC'),
        ]);

        $summary = $this->dispatchAt('2026-12-28 19:00:00');

        $this->assertSame(0, $summary->sent);
        $this->assertCount(0, $this->sender->sent);
        $this->assertSame(0, ReminderDelivery::count());
    }

    public function test_paused_routine_is_skipped(): void
    {
        $this->at('2026-12-28 10:00:00');
        $user = User::factory()->create(['timezone' => 'UTC']);
        $this->routine($user, ['is_active' => false]);
        $this->at('2026-12-28 10:05:00');
        $this->subscription($user);

        $summary = $this->dispatchAt('2026-12-28 19:00:00');

        $this->assertSame(0, $summary->sent);
        $this->assertCount(0, $this->sender->sent);
    }

    public function test_created_after_end_time_does_not_fire(): void
    {
        $this->at('2026-12-28 10:00:00');
        $user = User::factory()->create(['timezone' => 'UTC']);
        $this->subscription($user);
        $this->at('2026-12-28 19:05:00');
        $this->routine($user, ['start_time' => '18:00', 'end_time' => '19:00']);

        $summary = $this->dispatchAt('2026-12-28 19:06:00');

        $this->assertSame(0, $summary->sent);
        $this->assertCount(0, $this->sender->sent);
    }

    public function test_edit_into_past_and_reactivation_after_end_do_not_fire(): void
    {
        $this->at('2026-12-28 10:00:00');
        $user = User::factory()->create(['timezone' => 'UTC']);
        $edited = $this->routine($user, ['start_time' => '17:00', 'end_time' => '20:00', 'days_of_week' => [1]]);
        $paused = $this->routine($user, ['start_time' => '20:00', 'end_time' => '21:00', 'days_of_week' => [1], 'is_active' => false]);
        $this->at('2026-12-28 10:05:00');
        $this->subscription($user);

        $this->at('2026-12-28 19:02:00');
        $edited->update(['end_time' => '19:00']);
        $paused->update(['is_active' => true]);

        $summary = $this->dispatchAt('2026-12-28 19:03:00');

        $this->assertSame(0, $summary->sent);
        $this->assertCount(0, $this->sender->sent);
    }

    public function test_title_edit_before_due_still_sends(): void
    {
        [$user, $routine] = $this->standardSetup();
        $this->at('2026-12-28 18:59:00');
        $routine->update(['title' => 'Renamed study']);

        $summary = $this->dispatchAt('2026-12-28 19:00:00');

        $this->assertSame(1, $summary->sent);
        $this->assertSame("Time's up: Renamed study", $this->sender->sent[0]['payload']['title']);
    }

    public function test_subscription_added_after_scheduled_for_is_skipped_while_older_one_is_notified(): void
    {
        $this->at('2026-12-28 10:00:00');
        $user = User::factory()->create(['timezone' => 'UTC']);
        $routine = $this->routine($user);
        $this->at('2026-12-28 10:05:00');
        $old = $this->subscription($user);
        $this->at('2026-12-28 19:01:00');
        $new = $this->subscription($user);

        $summary = $this->dispatchAt('2026-12-28 19:02:00');

        $this->assertSame(1, $summary->sent);
        $this->assertSame(1, $summary->skipped);
        $this->assertSame([$old->id], array_column($this->sender->sent, 'subscription_id'));
        $this->assertNull($new->fresh()->last_success_at);
        $this->assertSame(1, ReminderDelivery::count());
    }

    public function test_endpoint_transfer_to_another_user_stops_old_user_and_does_not_backfill_new_user(): void
    {
        $this->at('2026-12-28 10:00:00');
        $first = User::factory()->create(['timezone' => 'UTC']);
        $second = User::factory()->create(['timezone' => 'UTC']);
        $this->routine($first);
        $this->routine($second);
        $this->at('2026-12-28 10:05:00');
        $subscription = $this->subscription($first);
        $token = $second->createToken('web')->plainTextToken;
        $this->at('2026-12-28 19:01:00');

        $this->postJson('/api/push/subscriptions', [
            'endpoint' => $subscription->endpoint,
            'keys' => ['p256dh' => 'new-p256dh', 'auth' => 'new-auth'],
        ], ['Authorization' => 'Bearer '.$token])->assertCreated();

        $this->assertSame($second->id, $subscription->fresh()->user_id);
        $this->assertSame('2026-12-28 19:01:00', $subscription->fresh()->subscribed_at->format('Y-m-d H:i:s'));

        $summary = $this->dispatchAt('2026-12-28 19:02:00');

        $this->assertSame(0, $summary->sent);
        $this->assertSame(1, $summary->skipped);
        $this->assertCount(0, $this->sender->sent);
        $this->assertSame(0, ReminderDelivery::count());
    }

    public function test_repeat_dispatch_sends_only_once(): void
    {
        $this->standardSetup();

        $first = $this->dispatchAt('2026-12-28 19:00:00');
        $second = $this->dispatchAt('2026-12-28 19:00:30');

        $this->assertSame(1, $first->sent);
        $this->assertSame(['sent' => 0, 'failed' => 0, 'skipped' => 1, 'pruned' => 0], $second->toArray());
        $this->assertCount(1, $this->sender->sent);
        $this->assertSame(1, ReminderDelivery::sole()->attempts);
    }

    public function test_failure_is_retried_next_minute_then_marks_sent(): void
    {
        [, , $subscription] = $this->standardSetup();
        $this->sender->failFor($subscription->id, new RuntimeException('push service down'));

        $first = $this->dispatchAt('2026-12-28 19:00:00');
        $this->assertSame(1, $first->failed);
        $delivery = ReminderDelivery::sole();
        $this->assertSame('failed', $delivery->status);
        $this->assertSame(1, $delivery->attempts);
        $this->assertSame('push service down', $delivery->error);
        $this->assertSame('2026-12-28 19:00:00', $delivery->last_attempt_at->format('Y-m-d H:i:s'));
        $this->assertSame('2026-12-28 19:00:00', $subscription->fresh()->last_failure_at->format('Y-m-d H:i:s'));
        $this->assertCount(0, $this->sender->sent);

        $second = $this->dispatchAt('2026-12-28 19:01:00');
        $this->assertSame(1, $second->sent);
        $delivery->refresh();
        $this->assertSame('sent', $delivery->status);
        $this->assertSame(2, $delivery->attempts);
        $this->assertSame('2026-12-28 19:01:00', $delivery->sent_at->format('Y-m-d H:i:s'));
        $this->assertNull($delivery->error);
        $this->assertSame('2026-12-28 19:01:00', $subscription->fresh()->last_success_at->format('Y-m-d H:i:s'));
        $this->assertCount(1, $this->sender->sent);
    }

    public function test_no_fourth_attempt_after_three_failures(): void
    {
        [, , $subscription] = $this->standardSetup();
        $this->sender->failAlwaysFor($subscription->id);

        $this->assertSame(1, $this->dispatchAt('2026-12-28 19:00:00')->failed);
        $this->assertSame(1, $this->dispatchAt('2026-12-28 19:01:00')->failed);
        $this->assertSame(1, $this->dispatchAt('2026-12-28 19:02:00')->failed);

        $fourth = $this->dispatchAt('2026-12-28 19:03:00');
        $this->assertSame(['sent' => 0, 'failed' => 0, 'skipped' => 1, 'pruned' => 0], $fourth->toArray());
        $delivery = ReminderDelivery::sole();
        $this->assertSame(3, $delivery->attempts);
        $this->assertSame('failed', $delivery->status);
        $this->assertSame('2026-12-28 19:02:00', $delivery->last_attempt_at->format('Y-m-d H:i:s'));
        $this->assertCount(0, $this->sender->sent);
    }

    public function test_gone_subscription_is_deleted_with_its_delivery_row(): void
    {
        [, , $subscription] = $this->standardSetup();
        $this->sender->failFor($subscription->id, new PushSubscriptionGoneException('gone'));

        $summary = $this->dispatchAt('2026-12-28 19:00:00');

        $this->assertSame(1, $summary->failed);
        $this->assertDatabaseMissing('push_subscriptions', ['id' => $subscription->id]);
        $this->assertSame(0, ReminderDelivery::count());
    }

    public function test_extending_end_after_sent_does_not_send_again(): void
    {
        [$user, $routine] = $this->standardSetup();
        $this->assertSame(1, $this->dispatchAt('2026-12-28 19:00:00')->sent);

        $this->at('2026-12-28 19:05:00');
        $routine->update(['end_time' => '20:00']);
        $later = $this->dispatchAt('2026-12-28 20:00:00');

        $this->assertSame(0, $later->sent);
        $this->assertSame(1, $later->skipped);
        $this->assertCount(1, $this->sender->sent);
        $this->assertSame('sent', ReminderDelivery::sole()->status);
    }

    public function test_extending_end_before_due_uses_new_end_time(): void
    {
        [$user, $routine] = $this->standardSetup();
        $this->at('2026-12-28 18:50:00');
        $routine->update(['end_time' => '19:10']);

        $before = $this->dispatchAt('2026-12-28 19:00:00');
        $this->assertSame(0, $before->sent);

        $atNewEnd = $this->dispatchAt('2026-12-28 19:10:00');
        $this->assertSame(1, $atNewEnd->sent);
        $this->assertCount(1, $this->sender->sent);
    }

    public function test_cross_midnight_catch_up_uses_previous_local_date(): void
    {
        $this->at('2026-12-28 00:00:00');
        $user = User::factory()->create(['timezone' => 'Asia/Phnom_Penh']);
        $monday = $this->routine($user, [
            'title' => 'Late review',
            'start_time' => '23:30',
            'end_time' => '23:58',
            'days_of_week' => [1],
        ]);
        $tuesday = $this->routine($user, [
            'title' => 'Tuesday late',
            'start_time' => '23:30',
            'end_time' => '23:58',
            'days_of_week' => [2],
        ]);
        $this->at('2026-12-28 00:05:00');
        $subscription = $this->subscription($user);

        $summary = $this->dispatchAt('2026-12-28 17:03:00');

        $this->assertSame(1, $summary->sent);
        $this->assertSame("routine-{$monday->id}-2026-12-28/{$subscription->id}", $this->sender->sent[0]['payload']['tag']);
        $row = DB::table('reminder_deliveries')->sole();
        $this->assertSame($monday->id, $row->routine_id);
        $this->assertSame('2026-12-28', $row->occurrence_date);
        $this->assertSame($tuesday->id, $tuesday->fresh()->id);
    }

    public function test_dst_spring_forward_resolves_to_next_valid_instant(): void
    {
        $this->at('2026-03-07 12:00:00');
        $user = User::factory()->create(['timezone' => 'America/New_York']);
        $this->routine($user, ['start_time' => '01:30', 'end_time' => '02:30', 'days_of_week' => [7]]);
        $this->at('2026-03-07 12:05:00');
        $this->subscription($user);

        $this->assertSame(0, $this->dispatchAt('2026-03-08 07:29:00')->sent);
        $summary = $this->dispatchAt('2026-03-08 07:30:00');

        $this->assertSame(1, $summary->sent);
        $this->assertSame('2026-03-08', DB::table('reminder_deliveries')->value('occurrence_date'));
    }

    public function test_dst_fall_back_uses_first_occurrence(): void
    {
        $this->at('2026-10-31 12:00:00');
        $user = User::factory()->create(['timezone' => 'America/New_York']);
        $this->routine($user, ['start_time' => '00:30', 'end_time' => '01:30', 'days_of_week' => [7]]);
        $this->at('2026-10-31 12:05:00');
        $this->subscription($user);

        $summary = $this->dispatchAt('2026-11-01 05:30:00');

        $this->assertSame(1, $summary->sent);
        $this->assertSame('2026-11-01', DB::table('reminder_deliveries')->value('occurrence_date'));
    }

    public function test_old_delivery_rows_are_pruned(): void
    {
        $this->at('2026-12-28 10:00:00');
        $user = User::factory()->create(['timezone' => 'UTC']);
        $routine = $this->routine($user, ['is_active' => false]);
        $subscription = $this->subscription($user);

        $old = ReminderDelivery::factory()->create([
            'routine_id' => $routine->id,
            'user_id' => $user->id,
            'push_subscription_id' => $subscription->id,
            'occurrence_date' => '2026-11-20',
            'scheduled_for' => '2026-11-20 19:00:00',
        ]);
        $recent = ReminderDelivery::factory()->create([
            'routine_id' => $routine->id,
            'user_id' => $user->id,
            'push_subscription_id' => $subscription->id,
            'occurrence_date' => '2026-12-20',
            'scheduled_for' => '2026-12-20 19:00:00',
        ]);
        DB::table('reminder_deliveries')->where('id', $old->id)->update(['created_at' => now()->subDays(31)]);
        DB::table('reminder_deliveries')->where('id', $recent->id)->update(['created_at' => now()->subDays(5)]);

        $summary = $this->dispatchAt('2026-12-28 10:00:00');

        $this->assertSame(1, $summary->pruned);
        $this->assertDatabaseMissing('reminder_deliveries', ['id' => $old->id]);
        $this->assertDatabaseHas('reminder_deliveries', ['id' => $recent->id]);
    }
}

