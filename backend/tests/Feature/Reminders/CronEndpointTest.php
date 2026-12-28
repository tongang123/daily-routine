<?php

namespace Tests\Feature\Reminders;

use App\Models\PushSubscription;
use App\Models\Routine;
use App\Models\User;
use App\Services\Reminders\PushSender;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Tests\Support\FakePushSender;
use Tests\TestCase;

class CronEndpointTest extends TestCase
{
    use RefreshDatabase;

    private FakePushSender $sender;

    protected function setUp(): void
    {
        parent::setUp();
        $this->sender = new FakePushSender;
        $this->app->instance(PushSender::class, $this->sender);
        config()->set('webpush.cron_secret', 'secret-123');
        config()->set('webpush.catch_up_minutes', 15);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function prepareDueRoutine(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $user = User::factory()->create(['timezone' => 'UTC']);
        Routine::factory()->create([
            'user_id' => $user->id,
            'start_time' => '18:00',
            'end_time' => '19:00',
            'days_of_week' => [1],
        ]);
        $this->travelTo(Carbon::parse('2026-12-28 10:05:00', 'UTC'));
        PushSubscription::factory()->create(['user_id' => $user->id, 'subscribed_at' => now()]);
        $this->travelTo(Carbon::parse('2026-12-28 19:00:00', 'UTC'));
    }

    public function test_rejects_missing_wrong_and_query_string_secrets(): void
    {
        $this->postJson('/api/cron/dispatch-due')->assertUnauthorized();
        $this->withHeader('X-Cron-Secret', 'wrong')->postJson('/api/cron/dispatch-due')->assertUnauthorized();
        $this->postJson('/api/cron/dispatch-due?secret=secret-123')->assertUnauthorized();
        $this->postJson('/api/cron/dispatch-due?X-Cron-Secret=secret-123')->assertUnauthorized();
        $this->assertCount(0, $this->sender->sent);
    }

    public function test_rejects_when_configured_secret_is_empty(): void
    {
        config()->set('webpush.cron_secret', '');

        $this->withHeader('X-Cron-Secret', '')
            ->postJson('/api/cron/dispatch-due')
            ->assertUnauthorized();
    }

    public function test_correct_header_returns_summary_and_dispatches_without_user_auth(): void
    {
        $this->prepareDueRoutine();

        $this->withHeader('X-Cron-Secret', 'secret-123')
            ->postJson('/api/cron/dispatch-due')
            ->assertOk()
            ->assertExactJson(['sent' => 1, 'failed' => 0, 'skipped' => 0, 'pruned' => 0]);

        $this->assertCount(1, $this->sender->sent);
    }

    public function test_artisan_command_uses_same_dispatcher_logic(): void
    {
        $this->prepareDueRoutine();

        $exitCode = Artisan::call('routine:dispatch-due');
        $output = Artisan::output();

        $this->assertSame(0, $exitCode);
        $this->assertStringContainsString('"sent":1', $output);
        $this->assertCount(1, $this->sender->sent);
    }
}
