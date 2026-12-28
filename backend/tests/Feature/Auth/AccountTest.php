<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AccountTest extends TestCase
{
    use RefreshDatabase;

    public function test_update_me_changes_name_and_timezone(): void
    {
        $user = User::factory()->create(['name' => 'Old Name', 'timezone' => 'UTC']);
        $token = $user->createToken('web')->plainTextToken;

        $this->withToken($token)->patchJson('/api/me', [
            'name' => 'New Name',
            'timezone' => 'Asia/Phnom_Penh',
        ])->assertOk()
            ->assertJsonPath('user.name', 'New Name')
            ->assertJsonPath('user.timezone', 'Asia/Phnom_Penh');

        $this->assertDatabaseHas('users', [
            'id' => $user->id,
            'name' => 'New Name',
            'timezone' => 'Asia/Phnom_Penh',
        ]);
    }

    public function test_update_me_rejects_invalid_timezone(): void
    {
        $user = User::factory()->create();
        $token = $user->createToken('web')->plainTextToken;

        $this->withToken($token)->patchJson('/api/me', ['timezone' => 'Not/AZone'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['timezone']);
    }
}
