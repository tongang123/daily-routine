<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Routine;
use App\Models\RoutineCompletion;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

class CompletionController extends Controller
{
    public function store(Request $request, Routine $routine, string $date): JsonResponse
    {
        $user = $this->authorizeTodayOccurrence($request, $routine, $date);

        $completion = RoutineCompletion::updateOrCreate(
            ['routine_id' => $routine->id, 'occurrence_date' => $date],
            ['user_id' => $user->id, 'completed_at' => CarbonImmutable::now('UTC')],
        );

        return response()->json([
            'routine_id' => $routine->id,
            'date' => $date,
            'completed_at' => $completion->completed_at->toISOString(),
        ]);
    }

    public function destroy(Request $request, Routine $routine, string $date): JsonResponse
    {
        $user = $this->authorizeTodayOccurrence($request, $routine, $date);

        RoutineCompletion::query()
            ->where('user_id', $user->id)
            ->where('routine_id', $routine->id)
            ->whereDate('occurrence_date', $date)
            ->delete();

        return response()->json(null, 204);
    }

    private function authorizeTodayOccurrence(Request $request, Routine $routine, string $date)
    {
        Gate::authorize('update', $routine);

        $user = $request->user();
        $validator = Validator::make(['date' => $date], ['date' => ['required', 'date_format:Y-m-d']]);
        if ($validator->fails()) {
            throw new ValidationException($validator);
        }

        $timezone = $user->timezone ?: 'UTC';
        $localNow = CarbonImmutable::now('UTC')->setTimezone($timezone);
        $today = $localNow->toDateString();

        if ($date !== $today) {
            throw ValidationException::withMessages([
                'date' => ['You can only change completions for today.'],
            ]);
        }

        $scheduledToday = in_array($localNow->dayOfWeekIso, array_map('intval', $routine->days_of_week ?? []), true);
        if (! $routine->is_active || ! $scheduledToday) {
            throw ValidationException::withMessages([
                'routine' => ['This routine is not scheduled today.'],
            ]);
        }

        return $user;
    }
}
