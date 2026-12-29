import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/api';
import type { Routine } from '../../types/api';
import {
  DEFAULT_ROUTINE_VALUES,
  applyDayPreset,
  dayPresetFor,
  formatDays,
  mapServerErrors,
  nextReminderPreview,
  routineSchema,
  toFormValues,
  toPayload,
  toggleDay,
  type RoutineFormValues,
} from './routineModel';

const valid: RoutineFormValues = {
  title: 'Read chapter 4',
  category: 'study',
  notes: '',
  start_time: '09:00',
  end_time: '10:00',
  days_of_week: [1, 2, 3, 4, 5, 6, 7],
  is_active: true,
};

function issuesFor(input: unknown) {
  const result = routineSchema.safeParse(input);
  expect(result.success).toBe(false);
  return result.success ? [] : result.error.issues;
}

describe('routineSchema', () => {
  it('accepts a complete routine and trims the title', () => {
    const result = routineSchema.safeParse({ ...valid, title: '  Read chapter 4  ' });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.title).toBe('Read chapter 4');
    }
  });

  it('rejects missing, whitespace-only and overlong titles', () => {
    expect(issuesFor({ ...valid, title: '   ' })).toEqual([
      expect.objectContaining({ path: ['title'], message: 'Give this block a title.' }),
    ]);
    expect(issuesFor({ ...valid, title: 'x'.repeat(81) })).toEqual([
      expect.objectContaining({
        path: ['title'],
        message: 'Keep the title to 80 characters or fewer.',
      }),
    ]);
  });

  it('rejects notes longer than 500 characters', () => {
    expect(issuesFor({ ...valid, notes: 'n'.repeat(501) })).toEqual([
      expect.objectContaining({
        path: ['notes'],
        message: 'Keep notes to 500 characters or fewer.',
      }),
    ]);
    const ok = routineSchema.safeParse({ ...valid, notes: 'n'.repeat(500) });
    expect(ok.success).toBe(true);
  });

  it('requires the end time to be after the start time', () => {
    for (const end of ['09:00', '08:30']) {
      expect(issuesFor({ ...valid, start_time: '09:00', end_time: end })).toEqual([
        expect.objectContaining({
          path: ['end_time'],
          message: 'End time must be after start time.',
        }),
      ]);
    }
    expect(routineSchema.safeParse({ ...valid, start_time: '09:00', end_time: '09:01' }).success).toBe(
      true,
    );
  });

  it('requires at least one weekday', () => {
    expect(issuesFor({ ...valid, days_of_week: [] })).toEqual([
      expect.objectContaining({ path: ['days_of_week'], message: 'Pick at least one day.' }),
    ]);
  });

  it('rejects malformed times, unknown categories and out-of-range weekdays', () => {
    expect(issuesFor({ ...valid, start_time: '9:00' }).map((issue) => issue.path)).toEqual([
      ['start_time'],
    ]);
    expect(issuesFor({ ...valid, end_time: '24:00' }).map((issue) => issue.path)).toEqual([
      ['end_time'],
    ]);
    expect(issuesFor({ ...valid, category: 'errands' }).map((issue) => issue.path)).toEqual([
      ['category'],
    ]);
    const dayIssues = issuesFor({ ...valid, days_of_week: [0, 8] });
    expect(dayIssues.every((issue) => issue.path[0] === 'days_of_week')).toBe(true);
  });

  it('exposes sensible defaults', () => {
    expect(DEFAULT_ROUTINE_VALUES).toEqual({
      title: '',
      category: 'study',
      notes: '',
      start_time: '09:00',
      end_time: '10:00',
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      is_active: true,
    });
    expect(routineSchema.safeParse({ ...DEFAULT_ROUTINE_VALUES, title: 'First block' }).success).toBe(true);
  });
});

describe('applyDayPreset and toggleDay', () => {
  it('applies each preset in Mon–Sun order', () => {
    expect(applyDayPreset([6, 7], 'everyday')).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(applyDayPreset([1, 2, 3, 4, 5, 6, 7], 'weekdays')).toEqual([1, 2, 3, 4, 5]);
    expect(applyDayPreset([1, 2, 3, 4, 5], 'weekends')).toEqual([6, 7]);
  });

  it('toggles a day on and off while keeping the order sorted', () => {
    expect(toggleDay([1, 3, 5], 2)).toEqual([1, 2, 3, 5]);
    expect(toggleDay([1, 2, 3, 5], 2)).toEqual([1, 3, 5]);
    expect(toggleDay([7, 1], 4)).toEqual([1, 4, 7]);
    expect(toggleDay([3], 3)).toEqual([]);
  });
});

describe('formatDays', () => {
  it('summarises common patterns', () => {
    expect(formatDays([1, 2, 3, 4, 5, 6, 7])).toBe('Every day');
    expect(formatDays([7, 6, 5, 4, 3, 2, 1])).toBe('Every day');
    expect(formatDays([1, 2, 3, 4, 5])).toBe('Weekdays');
    expect(formatDays([5, 4, 3, 2, 1])).toBe('Weekdays');
    expect(formatDays([6, 7])).toBe('Weekends');
    expect(formatDays([7, 6])).toBe('Weekends');
  });

  it('lists individual days in order for any other mix', () => {
    expect(formatDays([1, 3, 5])).toBe('Mon, Wed, Fri');
    expect(formatDays([5, 1, 3])).toBe('Mon, Wed, Fri');
    expect(formatDays([2])).toBe('Tue');
    expect(formatDays([1, 2, 3, 4, 5, 7])).toBe('Mon, Tue, Wed, Thu, Fri, Sun');
    expect(formatDays([6])).toBe('Sat');
  });
});

describe('dayPresetFor', () => {
  it('matches a preset regardless of the order of days', () => {
    expect(dayPresetFor([7, 6, 5, 4, 3, 2, 1])).toBe('everyday');
    expect(dayPresetFor([5, 1, 3, 2, 4])).toBe('weekdays');
    expect(dayPresetFor([7, 6])).toBe('weekends');
  });

  it('returns null for other combinations', () => {
    expect(dayPresetFor([1, 3, 5])).toBeNull();
    expect(dayPresetFor([])).toBeNull();
    expect(dayPresetFor([1, 2, 3, 4, 5, 6])).toBeNull();
  });
});

describe('nextReminderPreview', () => {
  // Tuesday 29 Dec 2026, 09:15 in Phnom Penh (UTC+7).
  const tuesdayMorning = new Date('2026-12-29T02:15:00.000Z');

  it('shows the next end time in the user timezone', () => {
    expect(
      nextReminderPreview(
        { days_of_week: [1, 2, 3, 4, 5, 6, 7], end_time: '10:00', is_active: true },
        'Asia/Phnom_Penh',
        tuesdayMorning,
      ),
    ).toBe('Next reminder: Tue, 29 Dec, 10:00');
  });

  it('respects the selected days and timezone', () => {
    expect(
      nextReminderPreview(
        { days_of_week: [6, 7], end_time: '10:00', is_active: true },
        'Asia/Phnom_Penh',
        tuesdayMorning,
      ),
    ).toBe('Next reminder: Sat, 2 Jan, 10:00');
    expect(
      nextReminderPreview(
        { days_of_week: [2], end_time: '10:00', is_active: true },
        'America/New_York',
        tuesdayMorning,
      ),
    ).toBe('Next reminder: Tue, 29 Dec, 10:00');
  });

  it('says the reminder is paused when the routine is inactive', () => {
    expect(
      nextReminderPreview(
        { days_of_week: [1, 2, 3, 4, 5, 6, 7], end_time: '10:00', is_active: false },
        'Asia/Phnom_Penh',
        tuesdayMorning,
      ),
    ).toContain('Paused');
  });

  it('shows a dash when no days are selected', () => {
    expect(
      nextReminderPreview(
        { days_of_week: [], end_time: '10:00', is_active: true },
        'Asia/Phnom_Penh',
        tuesdayMorning,
      ),
    ).toBe('Next reminder: —');
  });
});

describe('toPayload', () => {
  it('trims the title and notes, turns blank notes into null and sorts the days', () => {
    expect(
      toPayload({
        ...valid,
        title: '  Deep work  ',
        notes: '  Bring the outline.  ',
        days_of_week: [5, 1, 3, 1],
      }),
    ).toEqual({
      title: 'Deep work',
      category: 'study',
      notes: 'Bring the outline.',
      start_time: '09:00',
      end_time: '10:00',
      days_of_week: [1, 3, 5],
      is_active: true,
    });
  });

  it('sends null when notes are empty or only whitespace', () => {
    expect(toPayload({ ...valid, notes: '' }).notes).toBeNull();
    expect(toPayload({ ...valid, notes: '   \n ' }).notes).toBeNull();
  });
});

describe('toFormValues', () => {
  it('maps a routine to editable form values', () => {
    const routine: Routine = {
      id: 9,
      title: 'Call the bank',
      category: 'todo',
      notes: null,
      start_time: '09:30:00',
      end_time: '10:15:00',
      days_of_week: [5, 1, 3],
      is_active: false,
      created_at: null,
      updated_at: null,
    };

    expect(toFormValues(routine)).toEqual({
      title: 'Call the bank',
      category: 'todo',
      notes: '',
      start_time: '09:30',
      end_time: '10:15',
      days_of_week: [1, 3, 5],
      is_active: false,
    });
    expect(
      toFormValues({ ...routine, notes: 'Ask about the fee', start_time: '09:30', end_time: '10:15' })
        .notes,
    ).toBe('Ask about the fee');
  });
});

describe('mapServerErrors', () => {
  it('returns an empty mapping when there is no error', () => {
    expect(mapServerErrors(null)).toEqual({ form: null, fields: {} });
    expect(mapServerErrors(undefined)).toEqual({ form: null, fields: {} });
  });

  it('puts a schedule conflict in the top alert and nothing under fields', () => {
    const error = new ApiError('This block overlaps with "Work" on Monday.', 422, {
      schedule: ['This block overlaps with "Work" on Monday.'],
    });

    expect(mapServerErrors(error)).toEqual({
      form: 'This block overlaps with "Work" on Monday.',
      fields: {},
    });
  });

  it('maps known field errors to their fields without a top alert', () => {
    const error = new ApiError('The title field is required. (and 1 more error)', 422, {
      title: ['The title field is required.'],
      end_time: ['The end time must be a date after start time.'],
      'days_of_week.0': ['The selected days_of_week.0 is invalid.'],
    });

    expect(mapServerErrors(error)).toEqual({
      form: null,
      fields: {
        title: 'The title field is required.',
        end_time: 'The end time must be a date after start time.',
        days_of_week: 'The selected days_of_week.0 is invalid.',
      },
    });
  });

  it('keeps both the schedule alert and field errors when the server sends both', () => {
    const error = new ApiError('Validation failed', 422, {
      title: ['The title field is required.'],
      schedule: ['This block overlaps with "Study" on Tuesday.'],
    });

    expect(mapServerErrors(error)).toEqual({
      form: 'This block overlaps with "Study" on Tuesday.',
      fields: { title: 'The title field is required.' },
    });
  });

  it('falls back to the error message for non-field failures', () => {
    const serverError = new ApiError('Server Error', 500);
    expect(mapServerErrors(serverError)).toEqual({ form: 'Server Error', fields: {} });

    expect(mapServerErrors(new Error('Network down')).form).toBe('Network down');
    expect(mapServerErrors('something odd').form).toBe(
      'Couldn’t save this routine. Please try again.',
    );
  });
});
