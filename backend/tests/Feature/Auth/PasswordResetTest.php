<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use App\Notifications\ResetPasswordNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

class PasswordResetTest extends TestCase
{
    use RefreshDatabase;

    public function test_known_email_sends_reset_notification_with_frontend_url(): void
    {
        Notification::fake();
        $user = User::factory()->create(['email' => 'mia@example.com']);

        $this->postJson('/api/forgot-password', ['email' => 'MIA@example.com'])
            ->assertOk()
            ->assertExactJson(['message' => 'If that email exists, a reset link has been sent.']);

        Notification::assertSentTo($user, ResetPasswordNotification::class, function (ResetPasswordNotification $notification) use ($user) {
            $url = $notification->toMail($user)->actionUrl;

            return str_starts_with($url, 'http://localhost:5173/reset-password?token=')
                && str_contains($url, 'email=mia%40example.com');
        });
    }

    public function test_unknown_email_returns_ok_and_sends_nothing(): void
    {
        Notification::fake();

        $this->postJson('/api/forgot-password', ['email' => 'nobody@example.com'])
            ->assertOk()
            ->assertJsonPath('message', 'If that email exists, a reset link has been sent.');

        Notification::assertNothingSent();
    }

    public function test_reset_with_real_token_updates_password_and_revokes_tokens(): void
    {
        Notification::fake();
        $user = User::factory()->create(['email' => 'mia@example.com', 'password' => 'old-password']);
        $user->createToken('web');
        $token = Password::broker()->createToken($user);

        $this->postJson('/api/reset-password', [
            'token' => $token,
            'email' => 'MIA@example.com',
            'password' => 'new-password',
            'password_confirmation' => 'new-password',
        ])->assertOk()->assertExactJson(['message' => 'Password reset.']);

        $this->assertTrue(Hash::check('new-password', $user->fresh()->password));
        $this->assertSame(0, $user->tokens()->count());
    }

    public function test_bad_token_returns_validation_error(): void
    {
        $user = User::factory()->create();

        $this->postJson('/api/reset-password', [
            'token' => 'not-a-real-token',
            'email' => $user->email,
            'password' => 'new-password',
            'password_confirmation' => 'new-password',
        ])->assertUnprocessable()->assertJsonValidationErrors(['email']);
    }

    public function test_mismatched_confirmation_returns_validation_error(): void
    {
        $this->postJson('/api/reset-password', [
            'token' => 'anything',
            'email' => 'mia@example.com',
            'password' => 'new-password',
            'password_confirmation' => 'different-password',
        ])->assertUnprocessable()->assertJsonValidationErrors(['password']);
    }
}
