import { Check } from 'lucide-react';
import { CategoryChip } from '../../components/CategoryChip';
import type { TodayBlock } from '../../types/api';
import { BLOCK_STATUS_LABEL, clockInZone, type BlockStatus } from './today';

interface BlockRowProps {
  block: TodayBlock;
  status: BlockStatus;
  timezone: string;
  /** A completion request for this block is in flight. */
  pending: boolean;
  onToggle: (block: TodayBlock, complete: boolean) => void;
}

/** One entry on the day's timeline: time, category bar, status, notes and a done toggle. */
export function BlockRow({ block, status, timezone, pending, onToggle }: BlockRowProps) {
  const done = block.completed_at !== null;

  return (
    <li
      className={`block-row tone-${block.category}`}
      data-status={status}
      data-done={done ? 'true' : 'false'}
      data-pending={pending ? 'true' : 'false'}
    >
      <div className="block-row__time">
        <span className="block-row__start">{clockInZone(block.starts_at, timezone)}</span>
        <span className="block-row__end">{clockInZone(block.ends_at, timezone)}</span>
      </div>

      <div className="block-row__rail" aria-hidden="true">
        <span className="block-row__dot" />
      </div>

      <div className="block-row__card">
        <div className="block-row__main">
          <div className="block-row__meta">
            <span className={`status-pill status-pill--${status}`}>{BLOCK_STATUS_LABEL[status]}</span>
            {done && <span className="status-pill status-pill--done">Done</span>}
            <CategoryChip category={block.category} />
          </div>

          <h3 className="block-row__title">{block.title}</h3>
          {block.notes && <p className="block-row__notes">{block.notes}</p>}
        </div>

        <button
          type="button"
          className="block-check"
          aria-pressed={done}
          aria-label={done ? `Mark ${block.title} as not done` : `Mark ${block.title} as done`}
          disabled={pending}
          onClick={() => onToggle(block, !done)}
        >
          {pending ? (
            <span className="spinner" aria-hidden="true" />
          ) : (
            done && <Check aria-hidden="true" />
          )}
        </button>
      </div>
    </li>
  );
}
