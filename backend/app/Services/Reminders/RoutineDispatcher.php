<?php

namespace App\Services\Reminders;

use App\Exceptions\PushSubscriptionGoneException;
use App\Models\PushSubscription;
use App\Models\ReminderDelivery;
use App\Models\Routine;
use App\Models\RoutineCompletion;
use App\Models\User;
use App\Support\LocalTime;
use Carbon\CarbonImmutable;
use Throwable;

class RoutineDispatcher
{
    public function __construct(private PushSender $sender)
    {
    }

    public function dispatch(?CarbonImmutable $now = null): DispatchSummary
    {
        $now = ($now ?? CarbonImmutable::now('UTC'))->utc();
        $catchUpMinutes = max(0, (int) config('webpush.catch_up_minutes', 15));
        $windowStart = $now->subMinutes($catchUpMinutes);
        $ttl = (int) config('webpush.ttl', 900);

        $sent = 0;
        $failed = 0;
        $skipped = 0;

        User::query()->orderBy('id')->chunkById(100, function ($users) use ($now, $windowStart, $catchUpMinutes, $ttl, &$sent, &$failed, &$skipped): void {
            foreach ($users as $user) {
                $timezone = $this->validTimezone($user->timezone);
                $localNow = $now->setTimezone($timezone);
                $dates = array_values(array_unique([
                    $localNow->toDateString(),
                    $localNow->subMinutes($catchUpMinutes)->toDateString(),
                ]));

                $routines = $user->routines()->where('is_active', true)->orderBy('id')->get();
                if ($routines->isEmpty()) {
                    continue;
                }

                $subscriptions = $user->pushSubscriptions()->orderBy('id')->get();

                foreach ($dates as $date) {
                    $weekday = CarbonImmutable::parse($date, $timezone)->dayOfWeekIso;

                    foreach ($routines as $routine) {
                        if (! in_array($weekday, array_map('intval', $routine->days_of_week ?? []), true)) {
                            continue;
                        }

                        $scheduledFor = LocalTime::instantFor($date, $routine->end_time, $timezone);

                        if ($scheduledFor->lessThan($windowStart) || $scheduledFor->greaterThan($now)) {
                            continue;
                        }

                        if ($scheduledFor->lessThanOrEqualTo($routine->schedule_changed_at)) {
                            continue;
                        }

                        $completed = RoutineCompletion::query()
                            ->where('routine_id', $routine->id)
                            ->whereDate('occurrence_date', $date)
                            ->exists();

                        if ($completed) {
                            continue;
                        }

                        foreach ($subscriptions as $subscription) {
                            if ($scheduledFor->lessThanOrEqualTo($subscription->subscribed_at)) {
                                $skipped++;
                                continue;
                            }

                            $delivery = ReminderDelivery::query()->firstOrCreate(
                                [
                                    'routine_id' => $routine->id,
                                    'occurrence_date' => $date,
                                    'push_subscription_id' => $subscription->id,
                                ],
                                [
                                    'user_id' => $user->id,
                                    'scheduled_for' => $scheduledFor,
                                    'status' => 'pending',
                                    'attempts' => 0,
                                ],
                            );

                            if ($delivery->status === 'sent' || $delivery->attempts >= 3) {
                                $skipped++;
                                continue;
                            }

                            if (! $delivery->claimAttempt($now)) {
                                $skipped++;
                                continue;
                            }

                            $payload = [
                                'title' => "Time's up: {$routine->title}",
                                'body' => ($routine->category?->label() ?? 'Other').' block finished.',
                                'url' => '/today',
                                'tag' => "routine-{$routine->id}-{$date}/{$subscription->id}",
                                'icon' => '/icons/icon-192.png',
                                'badge' => '/badge-96.png',
                            ];

                            try {
                                $this->sender->send($subscription, $payload, $ttl);
                                $delivery->forceFill([
                                    'status' => 'sent',
                                    'sent_at' => $now,
                                    'error' => null,
                                ])->save();
                                $subscription->forceFill(['last_success_at' => $now])->save();
                                $sent++;
                            } catch (PushSubscriptionGoneException) {
                                $subscription->delete();
                                $failed++;
                            } catch (Throwable $exception) {
                                $delivery->forceFill([
                                    'status' => 'failed',
                                    'error' => mb_substr($exception->getMessage() ?: 'Push delivery failed.', 0, 500),
                                ])->save();
                                $subscription->forceFill(['last_failure_at' => $now])->save();
                                $failed++;
                            }
                        }
                    }
                }
            }
        });

        $pruned = ReminderDelivery::query()
            ->where('created_at', '<', $now->subDays(30))
            ->delete();

        return new DispatchSummary(
            sent: $sent,
            failed: $failed,
            skipped: $skipped,
            pruned: $pruned,
        );
    }

    private function validTimezone(?string $timezone): string
    {
        return $timezone && in_array($timezone, timezone_identifiers_list(), true)
            ? $timezone
            : 'UTC';
    }
}
