<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AuthTest extends TestCase
{
    use RefreshDatabase;

    public function test_register_returns_usable_token_and_lowercases_email(): void
    {
        $response = $this->postJson('/api/register', [
            'name' => 'Mia',
            'email' => 'Mia@Example.COM',
            'password' => 'secret123',
            'password_confirmation' => 'secret123',
            'timezone' => 'Asia/Phnom_Penh',
        ]);

        $response->assertCreated()
            ->assertJsonPath('user.email', 'mia@example.com')
            ->assertJsonPath('user.timezone', 'Asia/Phnom_Penh')
            ->assertJsonStructure(['token', 'user' => ['id', 'name', 'email', 'timezone']]);

        $token = $response->json('token');
        $this->withToken($token)->getJson('/api/me')
            ->assertOk()
            ->assertJsonPath('user.email', 'mia@example.com');

        $this->assertTrue(Hash::check('secret123', User::first()->password));
    }

    public function test_register_validation_errors(): void
    {
        User::factory()->create(['email' => 'taken@example.com']);

        $this->postJson('/api/register', [
            'name' => 'Mia',
            'email' => 'taken@example.com',
            'password' => 'short',
            'password_confirmation' => 'different',
            'timezone' => 'Mars/Olympus',
        ])->assertUnprocessable()
            ->assertJsonValidationErrors(['email', 'password', 'timezone']);
    }

    public function test_login_succeeds_with_correct_password_and_fails_otherwise(): void
    {
        User::factory()->create([
            'email' => 'mia@example.com',
            'password' => 'secret123',
        ]);

        $this->postJson('/api/login', ['email' => 'MIA@example.com', 'password' => 'wrong-pass'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['email']);

        $this->postJson('/api/login', ['email' => 'MIA@example.com', 'password' => 'secret123'])
            ->assertOk()
            ->assertJsonStructure(['token', 'user' => ['id', 'name', 'email', 'timezone']]);
    }

    public function test_me_requires_authentication(): void
    {
        $this->getJson('/api/me')->assertUnauthorized();
    }

    public function test_logout_revokes_only_current_token(): void
    {
        $user = User::factory()->create(['password' => 'secret123']);

        $deviceOne = $this->postJson('/api/login', ['email' => $user->email, 'password' => 'secret123'])->json('token');
        $deviceTwo = $this->postJson('/api/login', ['email' => $user->email, 'password' => 'secret123'])->json('token');

        $this->withToken($deviceOne)->postJson('/api/logout')->assertNoContent();

        $this->app['auth']->forgetGuards();
        $this->withToken($deviceOne)->getJson('/api/me')->assertUnauthorized();
        $this->app['auth']->forgetGuards();
        $this->withToken($deviceTwo)->getJson('/api/me')->assertOk();
        $this->assertSame(1, $user->tokens()->count());
    }

    public function test_register_and_login_are_rate_limited(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->postJson('/api/login', ['email' => 'nobody@example.com', 'password' => 'bad-pass'])->assertUnprocessable();
        }

        $this->postJson('/api/login', ['email' => 'nobody@example.com', 'password' => 'bad-pass'])->assertTooManyRequests();
    }
}
