<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\PushSubscriptionGoneException;
use App\Http\Controllers\Controller;
use App\Http\Requests\DeletePushSubscriptionRequest;
use App\Http\Requests\StorePushSubscriptionRequest;
use App\Models\PushSubscription;
use App\Services\Reminders\PushSender;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

class PushSubscriptionController extends Controller
{
    public function config(): JsonResponse
    {
        return response()->json([
            'public_key' => (string) config('webpush.vapid.public_key'),
        ]);
    }

    public function store(StorePushSubscriptionRequest $request): JsonResponse
    {
        $data = $request->validated();
        $user = $request->user();
        $now = CarbonImmutable::now('UTC');

        $attributes = [
            'p256dh' => $data['keys']['p256dh'],
            'auth' => $data['keys']['auth'],
            'content_encoding' => $data['content_encoding'] ?? 'aes128gcm',
            'user_agent' => $request->userAgent(),
        ];

        $subscription = PushSubscription::where('endpoint', $data['endpoint'])->first();

        if ($subscription === null) {
            $subscription = PushSubscription::create(array_merge($attributes, [
                'user_id' => $user->id,
                'endpoint' => $data['endpoint'],
                'subscribed_at' => $now,
            ]));
        } else {
            if ($subscription->user_id !== $user->id) {
                $attributes['user_id'] = $user->id;
                $attributes['subscribed_at'] = $now;
            }
            $subscription->update($attributes);
        }

        return response()->json([
            'data' => [
                'id' => $subscription->id,
                'subscribed_at' => $subscription->fresh()->subscribed_at->toISOString(),
            ],
        ], 201);
    }

    public function destroy(DeletePushSubscriptionRequest $request): JsonResponse
    {
        $request->user()->pushSubscriptions()
            ->where('endpoint', $request->validated('endpoint'))
            ->delete();

        return response()->json(null, 204);
    }

    public function status(Request $request): JsonResponse
    {
        $user = $request->user();
        $endpoint = $request->query('endpoint');

        return response()->json([
            'device_count' => $user->pushSubscriptions()->count(),
            'current_endpoint_registered' => is_string($endpoint)
                && $endpoint !== ''
                && $user->pushSubscriptions()->where('endpoint', $endpoint)->exists(),
        ]);
    }

    public function sendTest(Request $request, PushSender $sender): JsonResponse
    {
        $user = $request->user();
        $now = CarbonImmutable::now('UTC');
        $subscriptions = $user->pushSubscriptions()->orderBy('id')->get();

        $sent = 0;
        $failed = 0;
        $total = $subscriptions->count();
        $payload = [
            'title' => 'Daily Routine test',
            'body' => 'Notifications are working on this device.',
            'url' => '/today',
            'tag' => 'test-'.$now->getTimestampMs(),
            'icon' => '/icons/icon-192.png',
            'badge' => '/badge-96.png',
        ];
        $ttl = (int) config('webpush.ttl', 900);

        foreach ($subscriptions as $subscription) {
            try {
                $sender->send($subscription, $payload, $ttl);
                $subscription->forceFill(['last_success_at' => $now])->save();
                $sent++;
            } catch (PushSubscriptionGoneException) {
                $subscription->delete();
                $failed++;
            } catch (Throwable) {
                $subscription->forceFill(['last_failure_at' => $now])->save();
                $failed++;
            }
        }

        return response()->json([
            'sent' => $sent,
            'failed' => $failed,
            'total' => $total,
        ]);
    }
}
