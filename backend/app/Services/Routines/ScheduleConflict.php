<?php

namespace App\Services\Routines;

use App\Models\Routine;

class ScheduleConflict
{
    public function findConflict(
        int $userId,
        array $daysOfWeek,
        string $startTime,
        string $endTime,
        ?int $ignoreRoutineId = null,
    ): ?Routine {
        $days = array_values(array_unique(array_map('intval', $daysOfWeek)));

        return Routine::query()
            ->where('user_id', $userId)
            ->where('is_active', true)
            ->when($ignoreRoutineId !== null, fn ($query) => $query->whereKeyNot($ignoreRoutineId))
            ->orderBy('start_time')
            ->get()
            ->first(function (Routine $routine) use ($days, $startTime, $endTime): bool {
                $sharedDays = array_intersect($routine->days_of_week ?? [], $days);

                return $sharedDays !== []
                    && $routine->start_time < $endTime
                    && $routine->end_time > $startTime;
            });
    }
}
