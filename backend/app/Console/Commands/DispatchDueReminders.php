<?php

namespace App\Console\Commands;

use App\Services\Reminders\RoutineDispatcher;
use Illuminate\Console\Command;

class DispatchDueReminders extends Command
{
    protected $signature = 'routine:dispatch-due';

    protected $description = 'Send due routine push reminders';

    public function handle(RoutineDispatcher $dispatcher): int
    {
        $summary = $dispatcher->dispatch();

        $this->info(json_encode($summary->toArray()));

        return self::SUCCESS;
    }
}
