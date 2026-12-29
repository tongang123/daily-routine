import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  BellOff,
  CalendarClock,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  Smartphone,
  Sun,
} from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import { PUSH_EVENT } from '../../lib/push';
import { formatDayDate, formatDuration, localDateInTz, localTimeInTz } from '../../lib/time';
import type { TodayBlock } from '../../types/api';
import { usePush } from '../push/usePush';
import { BlockRow } from './BlockRow';
import { NowCard } from './NowCard';
import { ProgressRing } from './ProgressRing';
import {
  blockStatus,
  currentBlock,
  firstNameOf,
  greetingFor,
  nextBlock,
  sortBlocks,
  timeRangeInZone,
} from './today';
import { TODAY_QUERY_KEY, useServerNow, useToday, useToggleCompletion } from './useToday';

function resolveTimezone(timezone: string | undefined): string {
  const trimmed = (timezone ?? '').trim();
  if (trimmed !== '') {
    return trimmed;
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function progressNote(completed: number, total: number): string {
  if (completed === 0) {
    return 'Mark a block done when you finish it.';
  }
  if (completed >= total) {
    return 'Everything on today’s plan is done. Nicely paced.';
  }
  const left = total - completed;
  return left === 1 ? 'One block to go — you’re nearly there.' : `${left} blocks to go — one at a time.`;
}

/**
 * Nudges this device to turn reminders on. Shown on phones (iOS needs the app
 * on the Home Screen first) and on browsers that can subscribe right away, but
 * never once this device is subscribed or while the status is still being checked.
 */
function NotificationBanner() {
  const { environment, permission, subscribed, publicKeyMissing, loading } = usePush();

  if (loading || subscribed) {
    return null;
  }

  if (environment.kind === 'ios-install-required') {
    return (
      <aside className="today-banner" aria-label="Reminder notifications">
        <span className="today-banner__icon" aria-hidden="true">
          <Smartphone />
        </span>
        <div className="today-banner__text">
          <strong>Add to Home Screen to get reminders</strong>
          <span>On iPhone and iPad, reminders only work from the Home Screen app.</span>
        </div>
        <Link to="/settings#notifications" className="btn btn--secondary btn--sm today-banner__action">
          Show me how
          <ArrowRight aria-hidden="true" />
        </Link>
      </aside>
    );
  }

  if (environment.kind === 'ready' && !publicKeyMissing) {
    return (
      <aside className="today-banner" aria-label="Reminder notifications">
        <span className="today-banner__icon" aria-hidden="true">
          <BellOff />
        </span>
        <div className="today-banner__text">
          <strong>Reminders are off on this device</strong>
          <span>
            {permission === 'denied'
              ? 'Notifications are blocked in your browser. Open settings to see how to allow them.'
              : 'Turn on notifications so you’ll know the moment a block ends.'}
          </span>
        </div>
        <Link to="/settings#notifications" className="btn btn--secondary btn--sm today-banner__action">
          Turn on reminders
          <ArrowRight aria-hidden="true" />
        </Link>
      </aside>
    );
  }

  return null;
}

function TodaySkeleton() {
  return (
    <div className="today-skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">Loading today’s plan…</span>
      <div className="today-overview" aria-hidden="true">
        <div className="skeleton-card">
          <div className="skeleton skeleton-line skeleton-line--short" />
          <div className="skeleton skeleton-line skeleton-line--mid" />
        </div>
        <div className="skeleton-card">
          <div className="skeleton skeleton-line skeleton-line--short" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line skeleton-line--mid" />
        </div>
      </div>
      <div className="skeleton skeleton-block" aria-hidden="true" />
      <div className="skeleton skeleton-block" aria-hidden="true" />
    </div>
  );
}

export function TodayPage() {
  const { user } = useAuth();
  const timezone = resolveTimezone(user?.timezone);
  const queryClient = useQueryClient();
  const todayQuery = useToday();
  const { data, isPending, isError, isFetching, refetch } = todayQuery;
  const toggle = useToggleCompletion();
  const nowMs = useServerNow(data?.server_now);

  const now = new Date(nowMs);
  const localHour = localTimeInTz(timezone, now).hour;
  const localDate = localDateInTz(timezone, now);
  const dataDate = data?.date;

  // Cross midnight while the page stays open: ask the server for the new day once.
  const requestedDateRef = useRef<string | null>(null);
  useEffect(() => {
    if (!dataDate || localDate === dataDate || requestedDateRef.current === localDate) {
      return;
    }
    requestedDateRef.current = localDate;
    void refetch();
  }, [localDate, dataDate, refetch]);

  // A push from the service worker means a block just ended (or a test arrived):
  // refresh today's plan, including completion state, the moment it lands.
  useEffect(() => {
    const onPush = () => {
      void queryClient.invalidateQueries({ queryKey: TODAY_QUERY_KEY });
    };
    window.addEventListener(PUSH_EVENT, onPush);
    return () => window.removeEventListener(PUSH_EVENT, onPush);
  }, [queryClient]);

  const handleToggle = (block: TodayBlock, complete: boolean) => {
    if (!data) {
      return;
    }
    toggle.mutate({ routineId: block.id, date: data.date, complete, title: block.title });
  };

  const blocks = data ? sortBlocks(data.blocks) : [];
  const current = data ? currentBlock(blocks, nowMs) : null;
  const upNext = data ? nextBlock(blocks, nowMs) : null;
  const pendingRoutineId = toggle.isPending ? (toggle.variables?.routineId ?? null) : null;

  return (
    <div className="page today-page">
      <header className="page-head today-head">
        <div className="page-head__text">
          <span className="eyebrow">{formatDayDate(now, timezone)}</span>
          <h1 className="page-title">
            {greetingFor(localHour)}, {firstNameOf(user?.name)}
          </h1>
        </div>
        <div className="today-head__actions">
          <Link to="/routines/new" className="btn btn--primary btn--sm">
            <Plus aria-hidden="true" />
            Add block
          </Link>
          <Link to="/settings" className="btn btn--secondary btn--sm">
            <SettingsIcon aria-hidden="true" />
            Settings
          </Link>
        </div>
      </header>

      <NotificationBanner />

      {isPending && !data && <TodaySkeleton />}

      {isError && !data && (
        <div className="card error-panel" role="alert">
          <span className="error-panel__icon" aria-hidden="true">
            <AlertCircle />
          </span>
          <h2 className="error-panel__title">Couldn’t load today’s plan</h2>
          <p className="error-panel__text">Check your connection and try again. Your routines are safe.</p>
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

      {data && blocks.length === 0 && (
        <section className="empty-state today-empty" aria-labelledby="today-empty-title">
          <span className="empty-state__icon" aria-hidden="true">
            <Sun />
          </span>
          <h2 id="today-empty-title" className="empty-state__title">
            Your day is clear
          </h2>
          <p className="empty-state__text">
            Nothing is scheduled for today. Add a routine and it will show up here right on time.
          </p>
          <div className="empty-state__actions">
            <Link to="/routines/new" className="btn btn--primary">
              <Plus aria-hidden="true" />
              Add your first routine
            </Link>
          </div>
        </section>
      )}

      {data && blocks.length > 0 && (
        <>
          {isError && (
            <div className="alert alert--warn today-stale" role="status">
              <AlertCircle aria-hidden="true" />
              <span>Couldn’t refresh today’s plan. Showing the last version.</span>
              <button type="button" className="link-button" onClick={() => void refetch()}>
                Retry
              </button>
            </div>
          )}

          <div className="today-overview">
            <section className="card today-progress" aria-labelledby="today-progress-title">
              <ProgressRing completed={data.completed_count} total={data.total_count} />
              <div className="today-progress__text">
                <h2 id="today-progress-title" className="today-progress__label">
                  Today’s progress
                </h2>
                <p className="today-progress__count">
                  {data.completed_count} of {data.total_count} done
                </p>
                <p className="today-progress__note">{progressNote(data.completed_count, data.total_count)}</p>
              </div>
            </section>

            <NowCard block={current} next={upNext} nowMs={nowMs} timezone={timezone} />
          </div>

          {upNext && (
            <section className="up-next" aria-labelledby="up-next-title">
              <span className="up-next__icon" aria-hidden="true">
                <CalendarClock />
              </span>
              <div className="up-next__text">
                <h2 id="up-next-title" className="up-next__label">
                  Up next
                </h2>
                <p className="up-next__body">
                  <span className="up-next__title">{upNext.title}</span>
                  <span className="up-next__time">
                    {timeRangeInZone(upNext.starts_at, upNext.ends_at, timezone)} · starts in{' '}
                    {formatDuration(Math.max(0, Date.parse(upNext.starts_at) - nowMs))}
                  </span>
                </p>
              </div>
            </section>
          )}

          {toggle.isError && (
            <div className="alert alert--error" role="alert">
              <AlertCircle aria-hidden="true" />
              <span>
                Couldn’t update “{toggle.variables?.title ?? 'that block'}”. Your plan was put back the
                way it was — please try again.
              </span>
            </div>
          )}

          <section className="today-plan" aria-labelledby="today-plan-title">
            <div className="section-head">
              <h2 id="today-plan-title" className="section-title">
                Today’s plan
              </h2>
              <span className="today-plan__hint">Tap the circle to mark a block done</span>
            </div>
            <ol className="timeline" aria-labelledby="today-plan-title">
              {blocks.map((block) => (
                <BlockRow
                  key={block.id}
                  block={block}
                  status={blockStatus(block, nowMs)}
                  timezone={timezone}
                  pending={pendingRoutineId === block.id}
                  onToggle={handleToggle}
                />
              ))}
            </ol>
          </section>
        </>
      )}
    </div>
  );
}
