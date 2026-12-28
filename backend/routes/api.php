<?php

use App\Http\Controllers\Api\AccountController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CompletionController;
use App\Http\Controllers\Api\CronController;
use App\Http\Controllers\Api\PasswordResetController;
use App\Http\Controllers\Api\PushSubscriptionController;
use App\Http\Controllers\Api\RoutineController;
use App\Http\Controllers\Api\TodayController;
use Illuminate\Support\Facades\Route;

Route::get('/ping', fn () => ['ok' => true]);

Route::post('/register', [AuthController::class, 'register'])->middleware('throttle:10,1');
Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:10,1');
Route::post('/forgot-password', [PasswordResetController::class, 'forgot'])->middleware('throttle:6,1');
Route::post('/reset-password', [PasswordResetController::class, 'reset'])->middleware('throttle:6,1');
Route::get('/push/config', [PushSubscriptionController::class, 'config']);
Route::post('/cron/dispatch-due', CronController::class);

Route::middleware('auth:sanctum')->group(function () {
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/me', [AccountController::class, 'show']);
    Route::patch('/me', [AccountController::class, 'update']);

    Route::apiResource('routines', RoutineController::class);

    Route::get('/today', TodayController::class);
    Route::put('/routines/{routine}/completions/{date}', [CompletionController::class, 'store']);
    Route::delete('/routines/{routine}/completions/{date}', [CompletionController::class, 'destroy']);

    Route::post('/push/subscriptions', [PushSubscriptionController::class, 'store']);
    Route::delete('/push/subscriptions', [PushSubscriptionController::class, 'destroy']);
    Route::get('/push/status', [PushSubscriptionController::class, 'status']);
    Route::post('/push/test', [PushSubscriptionController::class, 'sendTest'])->middleware('throttle:6,1');
});
