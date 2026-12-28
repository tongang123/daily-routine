<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\RoutineResource;
use App\Models\RoutineCompletion;
use App\Support\LocalTime;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class TodayController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $user = $request->user();
        $timezone = $user->timezone ?: 'UTC';
        $now = CarbonImmutable::now('UTC');
        $localNow = $now->setTimezone($timezone);
        $date = $localNow->toDateString();
        $weekday = $localNow->dayOfWeekIso;

        $routines = $user->routines()
            ->where('is_active', true)
            ->orderBy('start_time')
            ->orderBy('id')
            ->get()
            ->filter(fn ($routine) => in_array($weekday, array_map('intval', $routine->days_of_week ?? []), true))
            ->values();

        $completions = RoutineCompletion::query()
            ->where('user_id', $user->id)
            ->whereDate('occurrence_date', $date)
            ->whereIn('routine_id', $routines->pluck('id'))
            ->get()
            ->keyBy('routine_id');

        $blocks = $routines->map(function ($routine) use ($request, $date, $timezone, $completions) {
            $base = (new RoutineResource($routine))->resolve($request);

            return array_merge($base, [
                'starts_at' => LocalTime::instantFor($date, $routine->start_time, $timezone)->toISOString(),
                'ends_at' => LocalTime::instantFor($date, $routine->end_time, $timezone)->toISOString(),
                'completed_at' => $completions->get($routine->id)?->completed_at?->toISOString(),
            ]);
        })->values();

        return response()->json([
            'date' => $date,
            'weekday' => $weekday,
            'timezone' => $timezone,
            'server_now' => $now->toISOString(),
            'blocks' => $blocks,
            'completed_count' => $blocks->filter(fn ($block) => $block['completed_at'] !== null)->count(),
            'total_count' => $blocks->count(),
        ]);
    }
}
