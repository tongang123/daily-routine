<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Reminders\RoutineDispatcher;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CronController extends Controller
{
    public function __invoke(Request $request, RoutineDispatcher $dispatcher): JsonResponse
    {
        $expected = (string) config('webpush.cron_secret');
        $provided = $request->header('X-Cron-Secret');

        if ($expected === '' || ! is_string($provided) || ! hash_equals($expected, $provided)) {
            return response()->json(['message' => 'Unauthorized.'], 401);
        }

        return response()->json($dispatcher->dispatch()->toArray());
    }
}
