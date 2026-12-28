<?php

namespace App\Models;

use Carbon\CarbonImmutable;
use Database\Factories\ReminderDeliveryFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ReminderDelivery extends Model
{
    /** @use HasFactory<ReminderDeliveryFactory> */
    use HasFactory;

    protected $fillable = [
        'routine_id',
        'user_id',
        'push_subscription_id',
        'occurrence_date',
        'scheduled_for',
        'status',
        'attempts',
        'last_attempt_at',
        'sent_at',
        'error',
    ];

    protected function casts(): array
    {
        return [
            'occurrence_date' => 'date:Y-m-d',
            'scheduled_for' => 'immutable_datetime',
            'last_attempt_at' => 'immutable_datetime',
            'sent_at' => 'immutable_datetime',
            'attempts' => 'integer',
        ];
    }

    public function routine(): BelongsTo
    {
        return $this->belongsTo(Routine::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function subscription(): BelongsTo
    {
        return $this->belongsTo(PushSubscription::class, 'push_subscription_id');
    }

    public function claimAttempt(CarbonImmutable $now): bool
    {
        $expectedAttempts = (int) $this->attempts;

        $claimed = static::query()
            ->whereKey($this->getKey())
            ->where('status', '!=', 'sent')
            ->where('attempts', '<', 3)
            ->where('attempts', $expectedAttempts)
            ->update([
                'attempts' => $expectedAttempts + 1,
                'last_attempt_at' => $now,
                'updated_at' => $now,
            ]);

        if ($claimed !== 1) {
            return false;
        }

        $this->forceFill([
            'attempts' => $expectedAttempts + 1,
            'last_attempt_at' => $now,
        ])->syncOriginal();

        return true;
    }
}
