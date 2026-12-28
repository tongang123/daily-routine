<?php

namespace Tests\Feature\Push;

use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class VapidCommandTest extends TestCase
{
    public function test_vapid_command_prints_public_and_private_keys(): void
    {
        $exitCode = Artisan::call('webpush:vapid');
        $output = Artisan::output();

        $this->assertSame(0, $exitCode);
        $this->assertStringContainsString('VAPID_PUBLIC_KEY=', $output);
        $this->assertStringContainsString('VAPID_PRIVATE_KEY=', $output);
    }
}
