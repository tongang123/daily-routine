<?php

namespace App\Http\Resources;

use App\Enums\RoutineCategory;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class RoutineResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $days = array_map('intval', $this->days_of_week ?? []);
        sort($days);

        return [
            'id' => $this->id,
            'title' => $this->title,
            'category' => $this->category instanceof RoutineCategory ? $this->category->value : $this->category,
            'notes' => $this->notes,
            'start_time' => $this->start_time,
            'end_time' => $this->end_time,
            'days_of_week' => $days,
            'is_active' => (bool) $this->is_active,
            'created_at' => $this->created_at?->toISOString(),
            'updated_at' => $this->updated_at?->toISOString(),
        ];
    }
}
