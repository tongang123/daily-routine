<?php

namespace App\Models;

use App\Enums\RoutineCategory;
use Database\Factories\RoutineFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Routine extends Model
{
    /** @use HasFactory<RoutineFactory> */
    use HasFactory;

    protected $fillable = [
        'user_id',
        'title',
        'category',
        'notes',
        'start_time',
        'end_time',
        'days_of_week',
        'is_active',
        'schedule_changed_at',
    ];

    protected function casts(): array
    {
        return [
            'category' => RoutineCategory::class,
            'days_of_week' => 'array',
            'is_active' => 'boolean',
            'schedule_changed_at' => 'immutable_datetime',
        ];
    }

    protected static function booted(): void
    {
        static::saving(function (Routine $routine): void {
            if ($routine->exists && ! $routine->isDirty(['start_time', 'end_time', 'days_of_week', 'is_active'])) {
                return;
            }

            $routine->schedule_changed_at = now();
        });
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function completions(): HasMany
    {
        return $this->hasMany(RoutineCompletion::class);
    }
}
