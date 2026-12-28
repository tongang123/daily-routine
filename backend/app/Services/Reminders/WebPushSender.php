<?php

namespace App\Services\Reminders;

use App\Exceptions\PushSubscriptionGoneException;
use App\Models\PushSubscription;
use GuzzleHttp\Client;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;
use RuntimeException;

class WebPushSender implements PushSender
{
    public function send(PushSubscription $subscription, array $payload, int $ttl = 900): void
    {
        $publicKey = (string) config('webpush.vapid.public_key');
        $privateKey = (string) config('webpush.vapid.private_key');
        $subject = (string) config('webpush.vapid.subject');

        if ($publicKey === '' || $privateKey === '') {
            throw new RuntimeException('VAPID keys are not configured.');
        }

        $webPush = new WebPush(
            auth: [
                'VAPID' => [
                    'subject' => $subject,
                    'publicKey' => $publicKey,
                    'privateKey' => $privateKey,
                ],
            ],
            defaultOptions: ['TTL' => $ttl, 'urgency' => 'normal'],
            client: new Client(['timeout' => 10, 'connect_timeout' => 5]),
        );

        $target = Subscription::create([
            'endpoint' => $subscription->endpoint,
            'keys' => [
                'p256dh' => $subscription->p256dh,
                'auth' => $subscription->auth,
            ],
            'contentEncoding' => $subscription->content_encoding ?: 'aes128gcm',
        ]);

        $report = $webPush->sendOneNotification(
            $target,
            json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ['TTL' => $ttl, 'urgency' => 'normal'],
        );

        if (! $report->isSuccess()) {
            if ($report->isSubscriptionExpired()) {
                throw new PushSubscriptionGoneException($report->getReason() ?: 'Subscription expired.');
            }

            throw new RuntimeException($report->getReason() ?: 'Push delivery failed.');
        }
    }
}
