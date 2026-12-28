<?php

namespace App\Support;

use Carbon\CarbonImmutable;

class LocalTime
{
    public static function instantFor(string $date, string $time, string $timezone): CarbonImmutable
    {
        return CarbonImmutable::createFromFormat('Y-m-d H:i', "{$date} {$time}", $timezone)->utc();
    }
}
