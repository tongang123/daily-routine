import { z } from 'zod';
import { ApiError } from '../../lib/api';
import {
  clockTime,
  formatDateTime,
  nextReminderAt,
  orderedDays,
  weekdayLabel,
} from '../../lib/time';
import type { Routine, RoutinePayload } from '../../types/api';

export const ROUTINE_CATEGORIES = ['study', 'work', 'todo', 'other'] as const;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const NOTES_MAX = 500;

export const routineSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Give this block a title.')
      .max(80, 'Keep the title to 80 characters or fewer.'),
    category: z.enum(ROUTINE_CATEGORIES),
    notes: z.string().max(NOTES_MAX, 'Keep notes to 500 characters or fewer.'),
    start_time: z.string().regex(TIME_PATTERN, 'Choose a start time.'),
    end_time: z.string().regex(TIME_PATTERN, 'Choose an end time.'),
    days_of_week: z.array(z.number().int().min(1).max(7)).min(1, 'Pick at least one day.'),
    is_active: z.boolean(),
  })
  .refine(
    (values) =>
      !TIME_PATTERN.test(values.start_time) ||
      !TIME_PATTERN.test(values.end_time) ||
      values.end_time > values.start_time,
    {
      message: 'End time must be after start time.',
      path: ['end_time'],
    },
  );

export type RoutineFormValues = z.infer<typeof routineSchema>;

export const NOTES_MAX_LENGTH = NOTES_MAX;

export const DEFAULT_ROUTINE_VALUES: RoutineFormValues = {
  title: '',
  category: 'study',
  notes: '',
  start_time: '09:00',
  end_time: '10:00',
  days_of_week: [1, 2, 3, 4, 5, 6, 7],
  is_active: true,
};

export type DayPreset = 'everyday' | 'weekdays' | 'weekends';

export const DAY_PRESET_LABEL: Record<DayPreset, string> = {
  everyday: 'Every day',
  weekdays: 'Weekdays',
  weekends: 'Weekends',
};

const PRESET_DAYS: Record<DayPreset, readonly number[]> = {
  everyday: [1, 2, 3, 4, 5, 6, 7],
  weekdays: [1, 2, 3, 4, 5],
  weekends: [6, 7],
};

/** Replaces the selected days with a preset (returned in Mon–Sun order). */
export function applyDayPreset(_days: readonly number[], preset: DayPreset): number[] {
  return [...PRESET_DAYS[preset]];
}

/** Which shortcut (if any) the selected days currently match. */
export function dayPresetFor(days: readonly number[]): DayPreset | null {
  const ordered = orderedDays(days);
  for (const preset of ['everyday', 'weekdays', 'weekends'] as const) {
    const presetDays = PRESET_DAYS[preset];
    if (ordered.length === presetDays.length && ordered.every((day, index) => day === presetDays[index])) {
      return preset;
    }
  }
  return null;
}

/** Adds a weekday when it is missing, removes it when present; result stays in Mon–Sun order. */
export function toggleDay(days: readonly number[], day: number): number[] {
  if (days.includes(day)) {
    return orderedDays(days.filter((value) => value !== day));
  }
  return orderedDays([...days, day]);
}

/** Human summary of the selected days: Every day / Weekdays / Weekends / Mon, Wed, Fri. */
export function formatDays(days: readonly number[]): string {
  const ordered = orderedDays(days);
  if (ordered.length === 7) {
    return 'Every day';
  }
  const isWeekdays = ordered.length === 5 && ordered.every((day) => day <= 5);
  if (isWeekdays) {
    return 'Weekdays';
  }
  if (ordered.length === 2 && ordered[0] === 6 && ordered[1] === 7) {
    return 'Weekends';
  }
  return ordered.map((day) => weekdayLabel(day, 'short')).join(', ');
}

/** Form values → API payload: trimmed title, blank notes become null, days sorted and deduped. */
export function toPayload(values: RoutineFormValues): RoutinePayload {
  const notes = values.notes.trim();
  return {
    title: values.title.trim(),
    category: values.category,
    notes: notes === '' ? null : notes,
    start_time: values.start_time,
    end_time: values.end_time,
    days_of_week: orderedDays(values.days_of_week),
    is_active: values.is_active,
  };
}

/** API routine → form values (blank notes for the textarea, "HH:MM" times for the inputs). */
export function toFormValues(routine: Routine): RoutineFormValues {
  return {
    title: routine.title,
    category: routine.category,
    notes: routine.notes ?? '',
    start_time: clockTime(routine.start_time),
    end_time: clockTime(routine.end_time),
    days_of_week: orderedDays(routine.days_of_week),
    is_active: routine.is_active,
  };
}

/**
 * Plain-language preview shown in the editor, e.g. `Next reminder: Tue, 29 Dec, 10:00`.
 * Paused routines say so; a routine with no days has no next reminder.
 */
export function nextReminderPreview(
  values: Pick<RoutineFormValues, 'days_of_week' | 'end_time' | 'is_active'>,
  timezone: string,
  now: Date = new Date(),
): string {
  if (!values.is_active) {
    return 'Paused — no reminder will be sent until this block is active again.';
  }
  const next = nextReminderAt(values.days_of_week, values.end_time, timezone, now);
  if (!next) {
    return 'Next reminder: —';
  }
  return `Next reminder: ${formatDateTime(next, timezone)}`;
}

export type ServerFieldErrors = Partial<Record<keyof RoutineFormValues, string>>;

export interface ServerErrorMapping {
  /** Message for the top-of-form alert (schedule conflicts and other form-level failures). */
  form: string | null;
  /** Messages that belong under a specific field. */
  fields: ServerFieldErrors;
}

const FORM_FIELDS: readonly (keyof RoutineFormValues)[] = [
  'title',
  'category',
  'notes',
  'start_time',
  'end_time',
  'days_of_week',
  'is_active',
];

const SAVE_FALLBACK = 'Couldn’t save this routine. Please try again.';

/**
 * Turns a failed save into something the form can show:
 * - `errors.schedule` (overlap rule) and unknown keys go to the top alert;
 * - known field keys (`title`, `end_time`, `days_of_week.0`, …) go under their field.
 */
export function mapServerErrors(error: unknown): ServerErrorMapping {
  if (error === null || error === undefined) {
    return { form: null, fields: {} };
  }
  if (!(error instanceof ApiError)) {
    const message = error instanceof Error && error.message ? error.message : SAVE_FALLBACK;
    return { form: message, fields: {} };
  }

  const fields: ServerFieldErrors = {};
  let schedule: string | null = null;
  const unmapped: string[] = [];

  for (const [key, messages] of Object.entries(error.errors)) {
    const first = messages[0];
    if (!first) {
      continue;
    }
    if (key === 'schedule') {
      schedule = first;
      continue;
    }
    const base = key.split('.')[0] as keyof RoutineFormValues;
    if (FORM_FIELDS.includes(base)) {
      fields[base] ??= first;
    } else {
      unmapped.push(first);
    }
  }

  const hasFieldErrors = Object.keys(fields).length > 0;
  const form = schedule ?? unmapped[0] ?? (hasFieldErrors ? null : error.message || SAVE_FALLBACK);
  return { form, fields };
}
