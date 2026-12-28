<?php

namespace Tests\Feature\Push;

use App\Exceptions\PushSubscriptionGoneException;
use App\Models\PushSubscription;
use App\Models\User;
use App\Services\Reminders\PushSender;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use RuntimeException;
use Tests\Support\FakePushSender;
use Tests\TestCase;

class PushSubscriptionTest extends TestCase
{
    use RefreshDatabase;

    private FakePushSender $sender;

    protected function setUp(): void
    {
        parent::setUp();
        $this->sender = new FakePushSender;
        $this->app->instance(PushSender::class, $this->sender);
        config()->set('webpush.vapid.public_key', 'test-public-key');
        config()->set('webpush.ttl', 900);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function auth(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($user->createToken('web')->plainTextToken);
    }

    private function subscriptionPayload(string $endpoint = 'https://push.example.test/abc'): array
    {
        return [
            'endpoint' => $endpoint,
            'keys' => ['p256dh' => 'public-key', 'auth' => 'auth-secret'],
            'content_encoding' => 'aes128gcm',
        ];
    }

    public function test_config_is_public(): void
    {
        $this->getJson('/api/push/config')
            ->assertOk()
            ->assertExactJson(['public_key' => 'test-public-key']);
    }

    public function test_register_new_subscription_returns_201_and_stores_user_agent(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $user = User::factory()->create();

        $this->auth($user)
            ->withHeader('User-Agent', 'TestPhone/1.0')
            ->postJson('/api/push/subscriptions', $this->subscriptionPayload())
            ->assertCreated()
            ->assertJsonPath('data.id', 1)
            ->assertJsonPath('data.subscribed_at', '2026-12-28T10:00:00.000000Z');

        $this->assertDatabaseHas('push_subscriptions', [
            'user_id' => $user->id,
            'endpoint' => 'https://push.example.test/abc',
            'p256dh' => 'public-key',
            'auth' => 'auth-secret',
            'content_encoding' => 'aes128gcm',
            'user_agent' => 'TestPhone/1.0',
        ]);
    }

    public function test_same_user_reregistration_preserves_subscribed_at_and_updates_keys(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $user = User::factory()->create();
        $this->auth($user)->postJson('/api/push/subscriptions', $this->subscriptionPayload())->assertCreated();

        $this->travelTo(Carbon::parse('2026-12-28 11:00:00', 'UTC'));
        $this->auth($user)->postJson('/api/push/subscriptions', [
            'endpoint' => 'https://push.example.test/abc',
            'keys' => ['p256dh' => 'new-public-key', 'auth' => 'new-auth'],
        ])->assertCreated()
            ->assertJsonPath('data.subscribed_at', '2026-12-28T10:00:00.000000Z');

        $subscription = PushSubscription::first();
        $this->assertSame('new-public-key', $subscription->p256dh);
        $this->assertSame('new-auth', $subscription->auth);
        $this->assertSame($user->id, $subscription->user_id);
    }

    public function test_different_user_takes_ownership_and_resets_subscribed_at(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $first = User::factory()->create();
        $second = User::factory()->create();
        $this->auth($first)->postJson('/api/push/subscriptions', $this->subscriptionPayload())->assertCreated();

        $this->travelTo(Carbon::parse('2026-12-28 11:00:00', 'UTC'));
        $this->auth($second)->postJson('/api/push/subscriptions', $this->subscriptionPayload())
            ->assertCreated()
            ->assertJsonPath('data.subscribed_at', '2026-12-28T11:00:00.000000Z');

        $this->assertSame(1, PushSubscription::count());
        $this->assertSame($second->id, PushSubscription::first()->user_id);
        $this->assertSame('2026-12-28 11:00:00', PushSubscription::first()->subscribed_at->format('Y-m-d H:i:s'));
    }

    public function test_delete_only_removes_callers_own_subscription(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $this->auth($owner)->postJson('/api/push/subscriptions', $this->subscriptionPayload())->assertCreated();

        $this->auth($other)->deleteJson('/api/push/subscriptions', ['endpoint' => 'https://push.example.test/abc'])
            ->assertNoContent();
        $this->assertSame(1, PushSubscription::count());

        $this->auth($owner)->deleteJson('/api/push/subscriptions', ['endpoint' => 'https://push.example.test/abc'])
            ->assertNoContent();
        $this->assertSame(0, PushSubscription::count());
    }

    public function test_status_reports_device_count_and_current_endpoint_registration(): void
    {
        $user = User::factory()->create();
        PushSubscription::factory()->create(['user_id' => $user->id, 'endpoint' => 'https://push.example.test/one']);
        PushSubscription::factory()->create(['user_id' => $user->id, 'endpoint' => 'https://push.example.test/two']);

        $this->auth($user)->getJson('/api/push/status?endpoint='.urlencode('https://push.example.test/two'))
            ->assertOk()
            ->assertExactJson(['device_count' => 2, 'current_endpoint_registered' => true]);

        $this->auth($user)->getJson('/api/push/status?endpoint='.urlencode('https://push.example.test/missing'))
            ->assertOk()
            ->assertExactJson(['device_count' => 2, 'current_endpoint_registered' => false]);

        $this->auth($user)->getJson('/api/push/status')
            ->assertOk()
            ->assertExactJson(['device_count' => 2, 'current_endpoint_registered' => false]);
    }

    public function test_test_notification_sends_to_all_devices_and_updates_last_success(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $user = User::factory()->create();
        $one = PushSubscription::factory()->create(['user_id' => $user->id]);
        $two = PushSubscription::factory()->create(['user_id' => $user->id]);

        $this->auth($user)->postJson('/api/push/test')
            ->assertOk()
            ->assertExactJson(['sent' => 2, 'failed' => 0, 'total' => 2]);

        $this->assertCount(2, $this->sender->sent);
        $payload = $this->sender->sent[0]['payload'];
        $this->assertSame('Daily Routine test', $payload['title']);
        $this->assertSame('Notifications are working on this device.', $payload['body']);
        $this->assertSame('/today', $payload['url']);
        $this->assertStringStartsWith('test-', $payload['tag']);
        $this->assertSame('/icons/icon-192.png', $payload['icon']);
        $this->assertSame('/badge-96.png', $payload['badge']);
        $this->assertSame(900, $this->sender->sent[0]['ttl']);
        $this->assertNotNull($one->fresh()->last_success_at);
        $this->assertNotNull($two->fresh()->last_success_at);
    }

    public function test_test_notification_handles_failures_and_gone_subscriptions(): void
    {
        $this->travelTo(Carbon::parse('2026-12-28 10:00:00', 'UTC'));
        $user = User::factory()->create();
        $failing = PushSubscription::factory()->create(['user_id' => $user->id]);
        $gone = PushSubscription::factory()->create(['user_id' => $user->id]);
        $this->sender->failFor($failing->id, new RuntimeException('push service down'));
        $this->sender->failFor($gone->id, new PushSubscriptionGoneException('gone'));

        $this->auth($user)->postJson('/api/push/test')
            ->assertOk()
            ->assertExactJson(['sent' => 0, 'failed' => 2, 'total' => 2]);

        $this->assertNotNull($failing->fresh()->last_failure_at);
        $this->assertNull($failing->fresh()->last_success_at);
        $this->assertDatabaseMissing('push_subscriptions', ['id' => $gone->id]);
    }

    public function test_push_routes_require_authentication(): void
    {
        $this->postJson('/api/push/subscriptions', $this->subscriptionPayload())->assertUnauthorized();
        $this->deleteJson('/api/push/subscriptions', ['endpoint' => 'https://push.example.test/abc'])->assertUnauthorized();
        $this->getJson('/api/push/status')->assertUnauthorized();
        $this->postJson('/api/push/test')->assertUnauthorized();
    }

    public function test_web_push_sender_requires_vapid_keys(): void
    {
        config()->set('webpush.vapid.public_key', '');
        config()->set('webpush.vapid.private_key', '');
        $subscription = PushSubscription::factory()->make();

        $sender = $this->app->make(\App\Services\Reminders\WebPushSender::class);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('VAPID keys are not configured.');
        $sender->send($subscription, ['title' => 'x']);
    }
}
