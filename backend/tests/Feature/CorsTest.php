<?php

namespace Tests\Feature;

use Tests\TestCase;

class CorsTest extends TestCase
{
    private function preflight(string $origin): \Illuminate\Testing\TestResponse
    {
        return $this->withHeaders([
            'Origin' => $origin,
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'content-type',
        ])->options('/api/login');
    }

    public function test_allows_the_configured_frontend_origin(): void
    {
        $this->preflight('http://localhost:5173')
            ->assertNoContent()
            ->assertHeader('Access-Control-Allow-Origin', 'http://localhost:5173');
    }

    public function test_allows_project_vercel_branch_and_deployment_aliases(): void
    {
        foreach ([
            'https://daily-routine-git-main-tongang123.vercel.app',
            'https://daily-routine-abc123def-tongang123.vercel.app',
        ] as $origin) {
            $this->preflight($origin)
                ->assertNoContent()
                ->assertHeader('Access-Control-Allow-Origin', $origin);
        }
    }

    public function test_does_not_echo_unrelated_origins(): void
    {
        $this->preflight('https://evil.example')
            ->assertHeaderMissing('Access-Control-Allow-Origin');

        $this->preflight('https://daily-routine-git-main-someoneelse.vercel.app')
            ->assertHeaderMissing('Access-Control-Allow-Origin');
    }
}
