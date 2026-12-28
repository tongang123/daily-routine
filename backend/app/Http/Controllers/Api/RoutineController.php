<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\RoutineRequest;
use App\Http\Resources\RoutineResource;
use App\Models\Routine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;

class RoutineController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $routines = $request->user()->routines()
            ->orderBy('start_time')
            ->orderBy('id')
            ->get();

        return RoutineResource::collection($routines);
    }

    public function store(RoutineRequest $request): JsonResponse
    {
        $data = $request->validated();
        $data['days_of_week'] = $this->sortedDays($data['days_of_week']);
        $data['is_active'] = $data['is_active'] ?? true;

        $routine = $request->user()->routines()->create($data);

        return response()->json(['data' => new RoutineResource($routine->fresh())], 201);
    }

    public function show(Routine $routine): JsonResponse
    {
        Gate::authorize('view', $routine);

        return response()->json(['data' => new RoutineResource($routine)]);
    }

    public function update(RoutineRequest $request, Routine $routine): JsonResponse
    {
        Gate::authorize('update', $routine);

        $data = $request->validated();
        if (array_key_exists('days_of_week', $data)) {
            $data['days_of_week'] = $this->sortedDays($data['days_of_week']);
        }

        $routine->update($data);

        return response()->json(['data' => new RoutineResource($routine->fresh())]);
    }

    public function destroy(Routine $routine): JsonResponse
    {
        Gate::authorize('delete', $routine);

        $routine->delete();

        return response()->json(null, 204);
    }

    private function sortedDays(array $days): array
    {
        $days = array_values(array_unique(array_map('intval', $days)));
        sort($days);

        return $days;
    }
}
