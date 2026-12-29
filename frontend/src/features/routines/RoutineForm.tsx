import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, BellRing } from 'lucide-react';
import { CATEGORIES, CATEGORY_LABEL } from '../../lib/categories';
import { WEEKDAYS, weekdayLabel } from '../../lib/time';
import type { RoutinePayload } from '../../types/api';
import {
  DEFAULT_ROUTINE_VALUES,
  DAY_PRESET_LABEL,
  NOTES_MAX_LENGTH,
  applyDayPreset,
  dayPresetFor,
  mapServerErrors,
  nextReminderPreview,
  routineSchema,
  toPayload,
  toggleDay,
  type DayPreset,
  type RoutineFormValues,
} from './routineModel';

export interface RoutineFormProps {
  defaultValues?: RoutineFormValues;
  timezone: string;
  submitLabel?: string;
  /** Persists the payload. Rejections are mapped to inline field errors and a top alert. */
  onSubmit: (payload: RoutinePayload) => Promise<void>;
  onCancel: () => void;
}

const DAY_PRESETS: readonly DayPreset[] = ['everyday', 'weekdays', 'weekends'];

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) {
    return null;
  }
  return (
    <p className="field__error" id={id}>
      <AlertCircle aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

export function RoutineForm({
  defaultValues,
  timezone,
  submitLabel = 'Save routine',
  onSubmit,
  onCancel,
}: RoutineFormProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    control,
    formState: { errors, isSubmitting },
  } = useForm<RoutineFormValues>({
    resolver: zodResolver(routineSchema),
    defaultValues: defaultValues ?? DEFAULT_ROUTINE_VALUES,
    mode: 'onTouched',
  });

  const values = useWatch({ control }) as RoutineFormValues;
  const activePreset = dayPresetFor(values.days_of_week);
  const notesCount = values.notes.length;
  const preview = nextReminderPreview(
    {
      days_of_week: values.days_of_week,
      end_time: values.end_time,
      is_active: values.is_active,
    },
    timezone,
  );

  const submit = handleSubmit(async (formValues) => {
    setFormError(null);
    clearErrors();
    try {
      await onSubmit(toPayload(formValues));
    } catch (error) {
      const mapping = mapServerErrors(error);
      if (mapping.form) {
        setFormError(mapping.form);
      }
      for (const [field, message] of Object.entries(mapping.fields)) {
        if (message) {
          setError(field as keyof RoutineFormValues, { type: 'server', message });
        }
      }
    }
  });

  return (
    <form className="card routine-form" onSubmit={submit} noValidate>
      {formError && (
        <div className="alert alert--error" role="alert">
          <AlertCircle aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <div className="field">
        <label className="field__label" htmlFor="routine-title">
          Title
        </label>
        <input
          id="routine-title"
          type="text"
          className="input"
          autoComplete="off"
          placeholder="e.g. Morning pages"
          aria-invalid={errors.title ? 'true' : undefined}
          aria-describedby={errors.title ? 'routine-title-error' : undefined}
          {...register('title')}
        />
        <FieldError id="routine-title-error" message={errors.title?.message} />
      </div>

      <div
        className="field"
        role="group"
        aria-labelledby="routine-category-label"
        aria-describedby={errors.category ? 'routine-category-error' : undefined}
      >
        <span className="field__label" id="routine-category-label">
          Category
        </span>
        <div className="category-picker">
          {CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              className={`category-option tone-${category}`}
              aria-pressed={values.category === category}
              onClick={() =>
                setValue('category', category, { shouldDirty: true, shouldValidate: true })
              }
            >
              <span className="category-option__dot" aria-hidden="true" />
              {CATEGORY_LABEL[category]}
            </button>
          ))}
        </div>
        <FieldError id="routine-category-error" message={errors.category?.message} />
      </div>

      <div className="field-row">
        <div className="field">
          <label className="field__label" htmlFor="routine-start">
            Starts
          </label>
          <input
            id="routine-start"
            type="time"
            className="input"
            aria-invalid={errors.start_time ? 'true' : undefined}
            aria-describedby={errors.start_time ? 'routine-start-error' : undefined}
            {...register('start_time')}
          />
          <FieldError id="routine-start-error" message={errors.start_time?.message} />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="routine-end">
            Ends
          </label>
          <input
            id="routine-end"
            type="time"
            className="input"
            aria-invalid={errors.end_time ? 'true' : undefined}
            aria-describedby={errors.end_time ? 'routine-end-error' : undefined}
            {...register('end_time')}
          />
          <FieldError id="routine-end-error" message={errors.end_time?.message} />
        </div>
      </div>

      <div
        className="field routine-days"
        role="group"
        aria-labelledby="routine-days-label"
        aria-describedby={errors.days_of_week ? 'routine-days-error' : undefined}
      >
        <span className="field__label" id="routine-days-label">
          Repeat on
        </span>

        <div className="day-presets" role="group" aria-label="Day shortcuts">
          {DAY_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="day-preset"
              aria-pressed={activePreset === preset}
              onClick={() =>
                setValue('days_of_week', applyDayPreset(values.days_of_week, preset), {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            >
              {DAY_PRESET_LABEL[preset]}
            </button>
          ))}
        </div>

        <div className="weekday-pills">
          {WEEKDAYS.map((day) => {
            const selected = values.days_of_week.includes(day);
            return (
              <button
                key={day}
                type="button"
                className="weekday-pill"
                aria-pressed={selected}
                aria-label={weekdayLabel(day, 'long')}
                onClick={() =>
                  setValue('days_of_week', toggleDay(values.days_of_week, day), {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              >
                {weekdayLabel(day, 'short')}
              </button>
            );
          })}
        </div>
        <FieldError id="routine-days-error" message={errors.days_of_week?.message} />
      </div>

      <div className="field">
        <div className="field__label-row">
          <label className="field__label" htmlFor="routine-notes">
            Notes <span className="field__optional">· optional</span>
          </label>
          <span
            id="routine-notes-count"
            className={`notes-count${notesCount > NOTES_MAX_LENGTH ? ' notes-count--over' : ''}`}
          >
            {notesCount}/{NOTES_MAX_LENGTH}
          </span>
        </div>
        <textarea
          id="routine-notes"
          className="textarea"
          rows={3}
          placeholder="Anything to remember when this block starts?"
          aria-invalid={errors.notes ? 'true' : undefined}
          aria-describedby={
            errors.notes ? 'routine-notes-error routine-notes-count' : 'routine-notes-count'
          }
          {...register('notes')}
        />
        <FieldError id="routine-notes-error" message={errors.notes?.message} />
      </div>

      <div className="switch-row">
        <div className="switch-row__text">
          <p className="switch-row__title" id="routine-active-label">
            Active
          </p>
          <p className="switch-row__hint" id="routine-active-hint">
            Paused blocks stay in your list but won’t appear on Today or send reminders.
          </p>
        </div>
        <button
          type="button"
          className="switch"
          role="switch"
          aria-checked={values.is_active}
          aria-labelledby="routine-active-label"
          aria-describedby="routine-active-hint"
          onClick={() => setValue('is_active', !values.is_active, { shouldDirty: true })}
        />
      </div>

      <div className="reminder-preview" data-paused={!values.is_active}>
        <span className="reminder-preview__icon" aria-hidden="true">
          <BellRing />
        </span>
        <p className="reminder-preview__text" aria-live="polite">
          {preview}
        </p>
      </div>

      <div className="routine-form__actions">
        <button
          type="button"
          className="btn btn--ghost"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Cancel
        </button>
        <button type="submit" className="btn btn--primary" disabled={isSubmitting}>
          {isSubmitting && <span className="spinner" aria-hidden="true" />}
          {isSubmitting ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
