import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api';

/**
 * Maps Laravel 422 field errors onto react-hook-form fields.
 * Returns a form-level message when the error is not tied to one of the fields
 * (server errors, network failures, or errors on keys the form does not show).
 */
export function applyApiErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: Array<Path<T>>,
  fallback: string,
): string | null {
  if (!(error instanceof ApiError)) {
    return fallback;
  }

  let matchedField = false;
  for (const field of fields) {
    const messages = error.errors[field as string];
    if (messages && messages.length > 0) {
      setError(field, { type: 'server', message: messages[0] });
      matchedField = true;
    }
  }

  const hasAnyFieldErrors = Object.values(error.errors).some((messages) => messages.length > 0);
  if (matchedField && hasAnyFieldErrors) {
    return null;
  }

  if (error.status === 422 && !hasAnyFieldErrors) {
    return 'Please check the form and try again.';
  }

  return error.message || fallback;
}
