import { localTimeInTz } from '../../lib/time';
import type { TodayBlock } from '../../types/api';

type TimeRange = Pick<TodayBlock, 'starts_at' | 'ends_at'>;

export type BlockStatus = 'upcoming' | 'now' | 'ended';

export const BLOCK_STATUS_LABEL: Record<BlockStatus, string> = {
  upcoming: 'Upcoming',
  now: 'Now',
  ended: 'Ended',
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * `"HH:MM"` for an ISO instant in the user's IANA timezone. Today's blocks are
 * formatted in the profile timezone rather than the device's, so the plan reads
 * the same on a laptop that is travelling.
 */
export function clockInZone(iso: string, tz: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const { hour, minute } = localTimeInTz(tz, date);
  return `${pad2(hour)}:${pad2(minute)}`;
}

/** `"09:00 – 10:30"` for two ISO instants in the user's IANA timezone. */
export function timeRangeInZone(startIso: string, endIso: string, tz: string): string {
  return `${clockInZone(startIso, tz)} – ${clockInZone(endIso, tz)}`;
}

/** `upcoming` before the start, `now` from start (inclusive) to end (exclusive), then `ended`. */
export function blockStatus(block: TimeRange, nowMs: number): BlockStatus {
  const start = Date.parse(block.starts_at);
  const end = Date.parse(block.ends_at);
  if (nowMs < start) {
    return 'upcoming';
  }
  if (nowMs < end) {
    return 'now';
  }
  return 'ended';
}

/** A copy sorted by start time (ties broken by id so the order is stable). */
export function sortBlocks<T extends TimeRange & { id: number }>(blocks: readonly T[]): T[] {
  return [...blocks].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id - b.id,
  );
}

/** "Good morning" before 12:00, "Good afternoon" before 18:00, otherwise "Good evening". */
export function greetingFor(hour: number): string {
  const normalized = ((Math.trunc(hour) % 24) + 24) % 24;
  if (normalized < 12) {
    return 'Good morning';
  }
  if (normalized < 18) {
    return 'Good afternoon';
  }
  return 'Good evening';
}

/** The first block that has not started yet, if any. */
export function nextBlock<T extends TimeRange>(blocks: readonly T[], nowMs: number): T | null {
  const upcoming = blocks
    .filter((block) => blockStatus(block, nowMs) === 'upcoming')
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  return upcoming[0] ?? null;
}

/** The first block that is in progress right now, if any. */
export function currentBlock<T extends TimeRange>(blocks: readonly T[], nowMs: number): T | null {
  const current = blocks
    .filter((block) => blockStatus(block, nowMs) === 'now')
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  return current[0] ?? null;
}

/** Elapsed share of a block as a 0–100 number, clamped at both ends. */
export function blockProgress(block: TimeRange, nowMs: number): number {
  const start = Date.parse(block.starts_at);
  const end = Date.parse(block.ends_at);
  if (!(end > start)) {
    return 0;
  }
  const ratio = (nowMs - start) / (end - start);
  return Math.min(100, Math.max(0, ratio * 100));
}

/** Milliseconds left until the block ends (never negative). */
export function remainingMs(block: TimeRange, nowMs: number): number {
  return Math.max(0, Date.parse(block.ends_at) - nowMs);
}

/** "Maya Chen" → "Maya"; empty names fall back to "there". */
export function firstNameOf(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed === '' ? 'there' : trimmed.split(/\s+/)[0];
}
