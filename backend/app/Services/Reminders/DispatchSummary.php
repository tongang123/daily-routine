<?php

namespace App\Services\Reminders;

readonly class DispatchSummary
{
    public function __construct(
        public int $sent = 0,
        public int $failed = 0,
        public int $skipped = 0,
        public int $pruned = 0,
    ) {
    }

    public function toArray(): array
    {
        return [
            'sent' => $this->sent,
            'failed' => $this->failed,
            'skipped' => $this->skipped,
            'pruned' => $this->pruned,
        ];
    }
}
