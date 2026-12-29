import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, RefreshCw, SearchX, Trash2 } from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ApiError } from '../../lib/api';
import type { RoutinePayload } from '../../types/api';
import { RoutineForm } from './RoutineForm';
import { toFormValues } from './routineModel';
import {
  useCreateRoutine,
  useDeleteRoutine,
  useRoutine,
  useUpdateRoutine,
} from './useRoutines';

function BackLink() {
  return (
    <Link to="/routines" className="back-link">
      <ArrowLeft aria-hidden="true" />
      All routines
    </Link>
  );
}

function FormSkeleton() {
  return (
    <div className="card routine-form-skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">Loading routine…</span>
      <div className="skeleton skeleton-line skeleton-line--short" aria-hidden="true" />
      <div className="skeleton skeleton-field" aria-hidden="true" />
      <div className="skeleton skeleton-line skeleton-line--short" aria-hidden="true" />
      <div className="skeleton skeleton-field" aria-hidden="true" />
      <div className="skeleton skeleton-field" aria-hidden="true" />
    </div>
  );
}

export function RoutineFormPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const timezone = user?.timezone || 'UTC';

  const isEdit = params.id !== undefined;
  const parsedId = isEdit ? Number(params.id) : undefined;
  const validId = typeof parsedId === 'number' && Number.isInteger(parsedId) && parsedId > 0;
  const routineQuery = useRoutine(isEdit && validId ? parsedId : undefined);
  const create = useCreateRoutine();
  const update = useUpdateRoutine();
  const remove = useDeleteRoutine();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const routine = isEdit && validId ? routineQuery.data : undefined;
  const queryError = routineQuery.error;
  const notFound =
    isEdit &&
    (!validId ||
      (queryError instanceof ApiError && (queryError.status === 404 || queryError.status === 403)));
  const loadFailed = isEdit && !notFound && routineQuery.isError;

  const goBack = () => navigate('/routines');

  const handleCreate = async (payload: RoutinePayload) => {
    await create.mutateAsync(payload);
    navigate('/routines');
  };

  const handleUpdate = async (payload: RoutinePayload) => {
    if (!routine) {
      return;
    }
    await update.mutateAsync({ id: routine.id, payload });
    navigate('/routines');
  };

  const closeDelete = () => {
    if (remove.isPending) {
      return;
    }
    setConfirmingDelete(false);
    remove.reset();
  };

  const confirmDelete = () => {
    if (!routine || remove.isPending) {
      return;
    }
    remove.mutate(routine.id, {
      onSuccess: () => {
        setConfirmingDelete(false);
        navigate('/routines');
      },
    });
  };

  return (
    <div className="page routine-form-page">
      <BackLink />

      <header className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">Routines</span>
          <h1 className="page-title">{isEdit ? 'Edit routine' : 'Add a routine'}</h1>
          <p className="page-sub">
            {isEdit
              ? routine
                ? `Adjust the time, days or details for “${routine.title}”.`
                : 'Adjust the time, days or details for this block.'
              : 'Pick a time, choose the days, and we’ll nudge you when the block ends.'}
          </p>
        </div>
      </header>

      {!isEdit && (
        <RoutineForm
          timezone={timezone}
          submitLabel="Save routine"
          onSubmit={handleCreate}
          onCancel={goBack}
        />
      )}

      {isEdit && notFound && (
        <section className="empty-state" aria-labelledby="routine-not-found-title">
          <span className="empty-state__icon" aria-hidden="true">
            <SearchX />
          </span>
          <h2 id="routine-not-found-title" className="empty-state__title">
            Routine not found
          </h2>
          <p className="empty-state__text">
            It may have been deleted, or the link is wrong. Your other routines are safe.
          </p>
          <div className="empty-state__actions">
            <Link to="/routines" className="btn btn--primary">
              <ArrowLeft aria-hidden="true" />
              Back to routines
            </Link>
          </div>
        </section>
      )}

      {isEdit && !notFound && loadFailed && (
        <div className="card error-panel" role="alert">
          <span className="error-panel__icon" aria-hidden="true">
            <AlertCircle />
          </span>
          <h2 className="error-panel__title">Couldn’t load this routine</h2>
          <p className="error-panel__text">
            Check your connection and try again. Nothing you’ve saved is lost.
          </p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void routineQuery.refetch()}
            disabled={routineQuery.isFetching}
          >
            {routineQuery.isFetching ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            {routineQuery.isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {isEdit && !notFound && !loadFailed && !routine && <FormSkeleton />}

      {isEdit && routine && (
        <>
          <RoutineForm
            key={routine.id}
            defaultValues={toFormValues(routine)}
            timezone={timezone}
            submitLabel="Save changes"
            onSubmit={handleUpdate}
            onCancel={goBack}
          />

          <div className="routine-danger">
            <div className="routine-danger__text">
              <p className="routine-danger__title">Delete this routine</p>
              <p>It will be removed from Today and stop sending reminders. This can’t be undone.</p>
            </div>
            <button
              type="button"
              className="btn btn--danger-ghost"
              onClick={() => {
                remove.reset();
                setConfirmingDelete(true);
              }}
            >
              <Trash2 aria-hidden="true" />
              Delete routine
            </button>
          </div>

          <ConfirmDialog
            open={confirmingDelete}
            title={`Delete “${routine.title}”?`}
            text="This removes the block and its reminders for good. You can’t undo this."
            confirmLabel="Delete routine"
            busyLabel="Deleting…"
            busy={remove.isPending}
            error={
              remove.isError ? 'Couldn’t delete this routine. Please try again.' : null
            }
            onCancel={closeDelete}
            onConfirm={confirmDelete}
          />
        </>
      )}
    </div>
  );
}
