import { AlarmClock, Sparkles } from 'lucide-react';
import { CategoryChip } from '../../components/CategoryChip';
import { formatDuration } from '../../lib/time';
import type { TodayBlock } from '../../types/api';
import { blockProgress, clockInZone, remainingMs, timeRangeInZone } from './today';

interface NowCardProps {
  /** The block in progress, or null when nothing is scheduled at this moment. */
  block: TodayBlock | null;
  /** The next block that has not started yet, if any. */
  next: TodayBlock | null;
  nowMs: number;
  timezone: string;
}

/**
 * The hero of the Today screen: a live countdown while a block is running, and a
 * calm "nothing right now" note with the next start time in between blocks.
 */
export function NowCard({ block, next, nowMs, timezone }: NowCardProps) {
  if (!block) {
    return (
      <section className="now-card now-card--idle" aria-labelledby="now-idle-title" data-state="idle">
        <div className="now-card__top">
          <span className="now-card__eyebrow">
            <AlarmClock aria-hidden="true" />
            Right now
          </span>
        </div>
        <h2 id="now-idle-title" className="now-card__title now-card__title--idle">
          Nothing scheduled right now
        </h2>
        <p className="now-card__next">
          {next ? (
            <>
              Next block at <strong>{clockInZone(next.starts_at, timezone)}</strong> — {next.title}
            </>
          ) : (
            'Nothing else on the plan for today.'
          )}
        </p>
      </section>
    );
  }

  const progress = blockProgress(block, nowMs);

  return (
    <section
      className="now-card now-card--live"
      aria-labelledby="now-title"
      data-state="now"
    >
      <div className="now-card__top">
        <span className="now-card__eyebrow">
          <Sparkles aria-hidden="true" />
          Happening now
        </span>
        <CategoryChip category={block.category} />
      </div>

      <h2 id="now-title" className="now-card__title">
        {block.title}
      </h2>

      {block.notes && <p className="now-card__notes">{block.notes}</p>}

      <div className="now-card__foot">
        <p className="now-card__remaining">
          <span className="now-card__remaining-value">{formatDuration(remainingMs(block, nowMs))}</span>
          <span className="now-card__remaining-label">remaining</span>
        </p>
        <p className="now-card__ends">
          Ends at <strong>{clockInZone(block.ends_at, timezone)}</strong>
        </p>
      </div>

      <div
        className="now-card__bar"
        role="progressbar"
        aria-label="Block progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
      >
        <span style={{ width: `${progress}%` }} />
      </div>

      <p className="visually-hidden">
        Scheduled {timeRangeInZone(block.starts_at, block.ends_at, timezone)}.
      </p>
    </section>
  );
}
