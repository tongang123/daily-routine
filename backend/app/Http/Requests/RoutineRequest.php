<?php

namespace App\Http\Requests;

use App\Enums\RoutineCategory;
use App\Models\Routine;
use App\Services\Routines\ScheduleConflict;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class RoutineRequest extends FormRequest
{
    private const WEEKDAYS = [
        1 => 'Monday',
        2 => 'Tuesday',
        3 => 'Wednesday',
        4 => 'Thursday',
        5 => 'Friday',
        6 => 'Saturday',
        7 => 'Sunday',
    ];

    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'title' => ['required', 'string', 'max:80'],
            'category' => ['required', Rule::enum(RoutineCategory::class)],
            'notes' => ['nullable', 'string', 'max:500'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
            'days_of_week' => ['required', 'array', 'min:1'],
            'days_of_week.*' => ['required', 'integer', 'distinct', 'between:1,7'],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }

    public function after(): array
    {
        return [
            function (Validator $validator): void {
                if ($validator->errors()->isNotEmpty()) {
                    return;
                }

                if (! $this->effectiveIsActive()) {
                    return;
                }

                $conflict = app(ScheduleConflict::class)->findConflict(
                    userId: (int) $this->user()->id,
                    daysOfWeek: array_map('intval', (array) $this->input('days_of_week', [])),
                    startTime: (string) $this->input('start_time'),
                    endTime: (string) $this->input('end_time'),
                    ignoreRoutineId: $this->ignoredRoutineId(),
                );

                if ($conflict === null) {
                    return;
                }

                $sharedDays = array_values(array_intersect(
                    array_map('intval', (array) $this->input('days_of_week', [])),
                    $conflict->days_of_week ?? [],
                ));
                sort($sharedDays);
                $names = array_map(fn (int $day) => self::WEEKDAYS[$day] ?? (string) $day, $sharedDays);

                $validator->errors()->add(
                    'schedule',
                    sprintf('This block overlaps with "%s" on %s.', $conflict->title, implode(', ', $names))
                );
            },
        ];
    }

    private function effectiveIsActive(): bool
    {
        if ($this->has('is_active')) {
            return $this->boolean('is_active');
        }

        $routine = $this->route('routine');

        return $routine instanceof Routine ? $routine->is_active : true;
    }

    private function ignoredRoutineId(): ?int
    {
        $routine = $this->route('routine');

        if ($routine instanceof Routine) {
            return $routine->id;
        }

        return is_numeric($routine) ? (int) $routine : null;
    }
}
