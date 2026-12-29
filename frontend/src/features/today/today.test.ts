import { describe, expect, it } from 'vitest';
import type { TodayBlock, TodayResponse } from '../../types/api';
import {
  blockProgress,
  blockStatus,
  clockInZone,
  currentBlock,
  firstNameOf,
  greetingFor,
  nextBlock,
  remainingMs,
  sortBlocks,
  timeRangeInZone,
} from './today';
import { withOptimisticCompletion } from './useToday';

function makeBlock(
  id: number,
  startsAt: string,
  endsAt: string,
  overrides: Partial<TodayBlock> = {},
): TodayBlock {
  return {
    id,
    title: `Block ${id}`,
    category: 'study',
    notes: null,
    start_time: '09:00',
    end_time: '10:00',
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    is_active: true,
    created_at: null,
    updated_at: null,
    starts_at: startsAt,
    ends_at: endsAt,
    completed_at: null,
    ...overrides,
  };
}

// Phnom Penh is UTC+7 all year (no DST).
const START = '2026-12-29T02:00:00.000Z'; // 09:00 local
const END = '2026-12-29T03:00:00.000Z'; // 10:00 local

describe('blockStatus', () => {
  const block = makeBlock(1, START, END);

  it('is upcoming before the start', () => {
    expect(blockStatus(block, Date.parse(START) - 1)).toBe('upcoming');
  });

  it('is now from the start (inclusive)', () => {
    expect(blockStatus(block, Date.parse(START))).toBe('now');
  });

  it('is still now one millisecond before the end', () => {
    expect(blockStatus(block, Date.parse(END) - 1)).toBe('now');
  });

  it('is ended at the end (exclusive) and after', () => {
    expect(blockStatus(block, Date.parse(END))).toBe('ended');
    expect(blockStatus(block, Date.parse(END) + 600_000)).toBe('ended');
  });
});

describe('sortBlocks', () => {
  it('sorts by start time and breaks ties by id without mutating the input', () => {
    const late = makeBlock(3, END, '2026-12-29T04:00:00.000Z');
    const earlyB = makeBlock(2, START, END);
    const earlyA = makeBlock(1, START, END);
    const input = [late, earlyB, earlyA];

    const sorted = sortBlocks(input);

    expect(sorted.map((block) => block.id)).toEqual([1, 2, 3]);
    expect(input.map((block) => block.id)).toEqual([3, 2, 1]);
    expect(sorted).not.toBe(input);
  });
});

describe('greetingFor', () => {
  it('says good morning before noon', () => {
    expect(greetingFor(0)).toBe('Good morning');
    expect(greetingFor(11)).toBe('Good morning');
  });

  it('says good afternoon from noon until 18:00', () => {
    expect(greetingFor(12)).toBe('Good afternoon');
    expect(greetingFor(17)).toBe('Good afternoon');
  });

  it('says good evening from 18:00 onwards', () => {
    expect(greetingFor(18)).toBe('Good evening');
    expect(greetingFor(23)).toBe('Good evening');
  });
});

describe('currentBlock and nextBlock', () => {
  const morning = makeBlock(1, START, END);
  const midday = makeBlock(2, END, '2026-12-29T04:00:00.000Z');
  const evening = makeBlock(3, '2026-12-29T11:00:00.000Z', '2026-12-29T12:00:00.000Z');
  const blocks = [evening, morning, midday];

  it('finds the block in progress', () => {
    expect(currentBlock(blocks, Date.parse(START) + 60_000)?.id).toBe(1);
    expect(currentBlock(blocks, Date.parse(END) + 60_000)?.id).toBe(2);
  });

  it('returns null when nothing is in progress', () => {
    expect(currentBlock(blocks, Date.parse(START) - 60_000)).toBeNull();
    expect(currentBlock(blocks, Date.parse(evening.ends_at) + 1)).toBeNull();
  });

  it('returns the first block that has not started yet', () => {
    expect(nextBlock(blocks, Date.parse(START) - 60_000)?.id).toBe(1);
    expect(nextBlock(blocks, Date.parse(START) + 60_000)?.id).toBe(2);
    expect(nextBlock(blocks, Date.parse(END))?.id).toBe(3);
  });

  it('returns null once every block has started', () => {
    expect(nextBlock(blocks, Date.parse(evening.starts_at) + 1)).toBeNull();
  });
});

describe('blockProgress and remainingMs', () => {
  const block = makeBlock(1, START, END);
  const start = Date.parse(START);
  const end = Date.parse(END);

  it('reports elapsed share as a clamped percentage', () => {
    expect(blockProgress(block, start - 10_000)).toBe(0);
    expect(blockProgress(block, start)).toBe(0);
    expect(blockProgress(block, start + (end - start) / 2)).toBe(50);
    expect(blockProgress(block, end)).toBe(100);
    expect(blockProgress(block, end + 10_000)).toBe(100);
  });

  it('returns 0 for a zero-length or inverted range', () => {
    expect(blockProgress(makeBlock(1, START, START), start)).toBe(0);
    expect(blockProgress(makeBlock(1, END, START), start)).toBe(0);
  });

  it('counts down to the end but never below zero', () => {
    expect(remainingMs(block, start)).toBe(3_600_000);
    expect(remainingMs(block, start + 1_500_000)).toBe(2_100_000);
    expect(remainingMs(block, end)).toBe(0);
    expect(remainingMs(block, end + 500_000)).toBe(0);
  });
});

describe('firstNameOf', () => {
  it('uses the first word of the name', () => {
    expect(firstNameOf('Maya Chen')).toBe('Maya');
    expect(firstNameOf('  Sam  ')).toBe('Sam');
  });

  it('falls back to "there" for empty or missing names', () => {
    expect(firstNameOf('')).toBe('there');
    expect(firstNameOf('   ')).toBe('there');
    expect(firstNameOf(undefined)).toBe('there');
  });
});

describe('clockInZone and timeRangeInZone', () => {
  it('formats instants in the profile timezone rather than the machine timezone', () => {
    expect(clockInZone('2026-12-29T02:00:00.000Z', 'Asia/Phnom_Penh')).toBe('09:00');
    expect(clockInZone('2026-12-29T03:30:00.000Z', 'Asia/Phnom_Penh')).toBe('10:30');
    expect(clockInZone('2026-12-29T02:00:00.000Z', 'UTC')).toBe('02:00');
    expect(clockInZone('2026-12-29T14:05:00.000Z', 'Asia/Tokyo')).toBe('23:05');
  });

  it('renders a range with an en dash', () => {
    expect(
      timeRangeInZone('2026-12-29T02:00:00.000Z', '2026-12-29T03:30:00.000Z', 'Asia/Phnom_Penh'),
    ).toBe('09:00 – 10:30');
  });

  it('passes through a value that is not a date', () => {
    expect(clockInZone('not-a-date', 'UTC')).toBe('not-a-date');
  });
});

describe('withOptimisticCompletion', () => {
  const base: TodayResponse = {
    date: '2026-12-29',
    weekday: 2,
    timezone: 'Asia/Phnom_Penh',
    server_now: '2026-12-29T03:15:30.000Z',
    blocks: [makeBlock(1, START, END), makeBlock(2, END, '2026-12-29T04:00:00.000Z')],
    completed_count: 0,
    total_count: 2,
  };

  it('marks a block done and updates the counts without mutating the cache value', () => {
    const next = withOptimisticCompletion(base, { routineId: 2, date: '2026-12-29', complete: true });

    expect(next.blocks[0].completed_at).toBeNull();
    expect(next.blocks[1].completed_at).toEqual(expect.any(String));
    expect(next.completed_count).toBe(1);
    expect(next.total_count).toBe(2);
    expect(base.blocks[1].completed_at).toBeNull();
    expect(base.completed_count).toBe(0);
  });

  it('clears a completion and recalculates the count', () => {
    const completed: TodayResponse = {
      ...base,
      blocks: [
        makeBlock(1, START, END, { completed_at: '2026-12-29T02:30:00.000Z' }),
        base.blocks[1],
      ],
      completed_count: 1,
    };

    const next = withOptimisticCompletion(completed, {
      routineId: 1,
      date: '2026-12-29',
      complete: false,
    });

    expect(next.blocks[0].completed_at).toBeNull();
    expect(next.completed_count).toBe(0);
    expect(next.total_count).toBe(2);
    expect(completed.blocks[0].completed_at).toBe('2026-12-29T02:30:00.000Z');
  });
});
