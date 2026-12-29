import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  CalendarRange,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import { CategoryChip } from '../../components/CategoryChip';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { formatDateTime, formatTimeRange, nextReminderAt } from '../../lib/time';
import type { Routine } from '../../types/api';
import { formatDays, toFormValues, toPayload } from './routineModel';
import { useDeleteRoutine, useRoutines, useUpdateRoutine } from './useRoutines';

function byStartTime(a: Routine, b: Routine): number {
  return a.start_time.localeCompare(b.start_time) || a.id - b.id;
}

interface RoutineRowProps {
  routine: Routine;
  timezone: string;
  pausing: boolean;
  onToggleActive: (routine: Routine) => void;
  onDelete: (routine: Routine) => void;
}

function RoutineRow({ routine, timezone, pausing, onToggleActive, onDelete }: RoutineRowProps) {
  const active = routine.is_active;
  const next = active
    ? nextReminderAt(routine.days_of_week, routine.end_time, timezone)
    : null;
  const actionLabel = active ? 'Pause' : 'Resume';
  const pendingLabel = active ? 'Pausing…' : 'Resuming…';

  return (
    <li className={`routine-card tone-${routine.category}`} data-active={active}>
      <div className="routine-card__main">
        <div className="routine-card__top">
          <span className="routine-card__time">{formatTimeRange(routine.start_time, routine.end_time)}</span>
          <CategoryChip category={routine.category} />
          {!active && <span className="status-pill status-pill--ended">Paused</span>}
        </div>
        <h3 className="routine-card__title">
          <Link to={`/routines/${routine.id}/edit`} className="routine-card__title-link">
            {routine.title}
          </Link>
        </h3>
        <p className="routine-card__meta">
          <Repeat aria-hidden="true" />
          <span>{formatDays(routine.days_of_week)}</span>
        </p>
        {routine.notes && <p className="routine-card__notes">{routine.notes}</p>}
        {next && (
          <p className="routine-card__next">
            <Bell aria-hidden="true" />
            <span>Next reminder: {formatDateTime(next, timezone)}</span>
          </p>
        )}
      </div>

      <div className="routine-card__actions">
        <Link
          to={`/routines/${routine.id}/edit`}
          className="btn btn--secondary btn--sm"
          aria-label={`Edit ${routine.title}`}
        >
          <Pencil aria-hidden="true" />
          Edit
        </Link>
        <button
          type="button"
          className="btn btn--secondary btn--sm"
          onClick={() => onToggleActive(routine)}
          disabled={pausing}
          aria-label={`${actionLabel} ${routine.title}`}
        >
          {pausing ? (
            <span className="spinner" aria-hidden="true" />
          ) : active ? (
            <Pause aria-hidden="true" />
          ) : (
            <Play aria-hidden="true" />
          )}
          {pausing ? pendingLabel : actionLabel}
        </button>
        <button
          type="button"
          className="btn btn--danger-ghost btn--sm"
          onClick={() => onDelete(routine)}
          aria-label={`Delete ${routine.title}`}
        >
          <Trash2 aria-hidden="true" />
          Delete
        </button>
      </div>
    </li>
  );
}

function RoutinesSkeleton() {
  return (
    <div className="routines-skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">Loading routines…</span>
      <div className="skeleton skeleton-line skeleton-line--short" aria-hidden="true" />
      {[0, 1, 2].map((item) => (
        <div key={item} className="skeleton routines-skeleton__card" aria-hidden="true" />
      ))}
    </div>
  );
}

export function RoutinesPage() {
  const { user } = useAuth();
  const timezone = user?.timezone || 'UTC';
  const { data, isPending, isError, isFetching, refetch } = useRoutines();
  const update = useUpdateRoutine();
  const remove = useDeleteRoutine();
  const [pendingDelete, setPendingDelete] = useState<Routine | null>(null);

  const routines = [...(data ?? [])].sort(byStartTime);
  const activeRoutines = routines.filter((routine) => routine.is_active);
  const pausedRoutines = routines.filter((routine) => !routine.is_active);

  const handleToggleActive = (routine: Routine) => {
    const payload = { ...toPayload(toFormValues(routine)), is_active: !routine.is_active };
    update.mutate({ id: routine.id, payload });
  };

  const failedUpdate =
    update.isError && update.variables
      ? routines.find((routine) => routine.id === update.variables?.id)
      : undefined;
  const failedVerb = update.variables?.payload.is_active === false ? 'pause' : 'resume';

  const openDelete = (routine: Routine) => {
    remove.reset();
    setPendingDelete(routine);
  };

  const closeDelete = () => {
    if (remove.isPending) {
      return;
    }
    setPendingDelete(null);
    remove.reset();
  };

  const confirmDelete = () => {
    if (!pendingDelete || remove.isPending) {
      return;
    }
    remove.mutate(pendingDelete.id, {
      onSuccess: () => setPendingDelete(null),
    });
  };

  return (
    <div className="page routines-page">
      <header className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">Daily Routine</span>
          <h1 className="page-title">Routines</h1>
          <p className="page-sub">
            Your weekly blocks. Pause one when life changes — it stays here until you need it again.
          </p>
        </div>
        <Link to="/routines/new" className="btn btn--primary">
          <Plus aria-hidden="true" />
          Add routine
        </Link>
      </header>

      {isPending && !data && <RoutinesSkeleton />}

      {isError && !data && (
        <div className="card error-panel" role="alert">
          <span className="error-panel__icon" aria-hidden="true">
            <AlertCircle />
          </span>
          <h2 className="error-panel__title">Couldn’t load your routines</h2>
          <p className="error-panel__text">
            Check your connection and try again. Nothing you’ve saved is lost.
          </p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            {isFetching ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {data && routines.length === 0 && (
        <section className="empty-state" aria-labelledby="routines-empty-title">
          <span className="empty-state__icon" aria-hidden="true">
            <CalendarRange />
          </span>
          <h2 id="routines-empty-title" className="empty-state__title">
            No routines yet
          </h2>
          <p className="empty-state__text">
            Add your first block — a study session, a work sprint, or a small to-do — and we’ll
            remind you when time’s up.
          </p>
          <div className="empty-state__actions">
            <Link to="/routines/new" className="btn btn--primary">
              <Plus aria-hidden="true" />
              Add your first routine
            </Link>
          </div>
        </section>
      )}

      {data && routines.length > 0 && (
        <>
          {isError && (
            <div className="alert alert--warn" role="status">
              <AlertCircle aria-hidden="true" />
              <span>Couldn’t refresh your routines. Showing the last version.</span>
              <button type="button" className="link-button" onClick={() => void refetch()}>
                Retry
              </button>
            </div>
          )}

          {update.isError && (
            <div className="alert alert--error" role="alert">
              <AlertCircle aria-hidden="true" />
              <span>
                Couldn’t {failedVerb} “{failedUpdate?.title ?? 'that block'}”. Your routine is
                unchanged — please try again.
              </span>
            </div>
          )}

          {activeRoutines.length > 0 && (
            <section aria-labelledby="routines-active-title">
              <div className="section-head">
                <h2 id="routines-active-title" className="section-title">
                  Active
                  <span className="section-count" aria-hidden="true">
                    {activeRoutines.length}
                  </span>
                </h2>
              </div>
              <ul className="routine-list">
                {activeRoutines.map((routine) => (
                  <RoutineRow
                    key={routine.id}
                    routine={routine}
                    timezone={timezone}
                    pausing={update.isPending && update.variables?.id === routine.id}
                    onToggleActive={handleToggleActive}
                    onDelete={openDelete}
                  />
                ))}
              </ul>
            </section>
          )}

          {pausedRoutines.length > 0 && (
            <section aria-labelledby="routines-paused-title">
              <div className="section-head">
                <h2 id="routines-paused-title" className="section-title">
                  Paused
                  <span className="section-count" aria-hidden="true">
                    {pausedRoutines.length}
                  </span>
                </h2>
              </div>
              <p className="routines-section-note">
                Paused blocks don’t show on Today and won’t send reminders. Resume one when you’re
                ready.
              </p>
              <ul className="routine-list">
                {pausedRoutines.map((routine) => (
                  <RoutineRow
                    key={routine.id}
                    routine={routine}
                    timezone={timezone}
                    pausing={update.isPending && update.variables?.id === routine.id}
                    onToggleActive={handleToggleActive}
                    onDelete={openDelete}
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete “${pendingDelete?.title ?? 'this routine'}”?`}
        text="This removes the block and its reminders for good. You can’t undo this."
        confirmLabel="Delete routine"
        busyLabel="Deleting…"
        busy={remove.isPending}
        error={
          remove.isError
            ? `Couldn’t delete “${pendingDelete?.title ?? 'this routine'}”. Please try again.`
            : null
        }
        onCancel={closeDelete}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
