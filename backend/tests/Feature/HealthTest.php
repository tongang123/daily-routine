<?php

namespace Tests\Feature;

use Tests\TestCase;

class HealthTest extends TestCase
{
    public function test_up_health_endpoint_returns_ok(): void
    {
        $this->get('/up')->assertOk();
    }

    public function test_api_ping_returns_json(): void
    {
        $this->getJson('/api/ping')
            ->assertOk()
            ->assertExactJson(['ok' => true]);
    }
}
