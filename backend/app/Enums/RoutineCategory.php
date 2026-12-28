<?php

namespace App\Enums;

enum RoutineCategory: string
{
    case Study = 'study';
    case Work = 'work';
    case Todo = 'todo';
    case Other = 'other';

    public function label(): string
    {
        return match ($this) {
            self::Study => 'Study',
            self::Work => 'Work',
            self::Todo => 'To-do',
            self::Other => 'Other',
        };
    }
}
