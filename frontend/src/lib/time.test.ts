import { describe, expect, it } from 'vitest';
import {
  clockTime,
  formatDateTime,
  formatDayDate,
  formatDuration,
  formatTimeRange,
  localDateInTz,
  localTimeInTz,
  nextReminderAt,
  orderedDays,
  sameUtcOffset,
  weekdayLabel,
} from './time';

describe('formatDuration', () => {
  it('formats an hour or more as "Xh MMm"', () => {
    expect(formatDuration(3_900_000)).toBe('1h 05m');
    expect(formatDuration(3_600_000)).toBe('1h 00m');
    expect(formatDuration(7_320_000)).toBe('2h 02m');
  });

  it('formats a minute or more as "Xm"', () => {
    expect(formatDuration(12 * 60_000)).toBe('12m');
    expect(formatDuration(60_000)).toBe('1m');
    expect(formatDuration(59 * 60_000 + 59_000)).toBe('59m');
  });

  it('formats less than a minute as "Xs"', () => {
    expect(formatDuration(45_000)).toBe('45s');
    expect(formatDuration(59_999)).toBe('59s');
    expect(formatDuration(500)).toBe('0s');
  });

  it('clamps zero, negative and non-finite values to "0s"', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(-5000)).toBe('0s');
    expect(formatDuration(Number.NaN)).toBe('0s');
  });
});

describe('time range formatting', () => {
  it('passes through "HH:MM" clock strings and pads single-digit hours', () => {
    expect(formatTimeRange('09:00', '10:30')).toBe('09:00 – 10:30');
    expect(formatTimeRange('9:05', '10:00')).toBe('09:05 – 10:00');
    expect(clockTime('18:45')).toBe('18:45');
  });

  it('renders ISO timestamps in the browser local time', () => {
    const start = new Date(2026, 11, 29, 9, 0, 0).toISOString();
    const end = new Date(2026, 11, 29, 10, 30, 0).toISOString();
    expect(formatTimeRange(start, end)).toBe('09:00 – 10:30');
  });
});

describe('localDateInTz', () => {
  it('uses the calendar date of the timezone, not UTC', () => {
    const instant = new Date('2026-12-28T18:30:00Z');
    expect(localDateInTz('Asia/Phnom_Penh', instant)).toBe('2026-12-29');
    expect(localDateInTz('UTC', instant)).toBe('2026-12-28');
    expect(localDateInTz('America/New_York', instant)).toBe('2026-12-28');
  });

  it('handles a date that is still yesterday in New York', () => {
    const instant = new Date('2026-12-29T03:00:00Z');
    expect(localDateInTz('America/New_York', instant)).toBe('2026-12-28');
    expect(localDateInTz('Asia/Phnom_Penh', instant)).toBe('2026-12-29');
  });

  it('reports the local hour for greetings', () => {
    expect(localTimeInTz('Asia/Phnom_Penh', new Date('2026-12-29T03:00:00Z')).hour).toBe(10);
    expect(localTimeInTz('UTC', new Date('2026-12-29T00:00:00Z')).hour).toBe(0);
  });
});

describe('nextReminderAt', () => {
  const UTC = 'UTC';

  it('returns today’s end time when it is still ahead in UTC', () => {
    // Tuesday 29 Dec 2026, 09:00 UTC
    const now = new Date('2026-12-29T09:00:00Z');
    const next = nextReminderAt([1, 2, 3, 4, 5, 6, 7], '10:00', UTC, now);
    expect(next?.toISOString()).toBe('2026-12-29T10:00:00.000Z');
  });

  it('rolls to the next matching weekday once today’s end time has passed', () => {
    // Tuesday 10:00:01 UTC — 10:00 today is already gone.
    const now = new Date('2026-12-29T10:00:01Z');
    expect(nextReminderAt([2], '10:00', UTC, now)?.toISOString()).toBe('2027-01-05T10:00:00.000Z');
    // Every day rolls to Wednesday.
    expect(nextReminderAt([1, 2, 3, 4, 5, 6, 7], '10:00', UTC, now)?.toISOString()).toBe(
      '2026-12-30T10:00:00.000Z',
    );
  });

  it('treats an end time exactly equal to now as already passed', () => {
    const now = new Date('2026-12-29T10:00:00Z');
    expect(nextReminderAt([2], '10:00', UTC, now)?.toISOString()).toBe('2027-01-05T10:00:00.000Z');
  });

  it('picks the next selected weekday later in the same week', () => {
    // Tuesday 09:00 UTC; only Fridays selected.
    const now = new Date('2026-12-29T09:00:00Z');
    expect(nextReminderAt([5], '18:30', UTC, now)?.toISOString()).toBe('2027-01-01T18:30:00.000Z');
  });

  it('returns null when no days are selected or the input is invalid', () => {
    const now = new Date('2026-12-29T09:00:00Z');
    expect(nextReminderAt([], '10:00', UTC, now)).toBeNull();
    expect(nextReminderAt([9, 0], '10:00', UTC, now)).toBeNull();
    expect(nextReminderAt([2], '25:00', UTC, now)).toBeNull();
    expect(nextReminderAt([2], 'not-a-time', UTC, now)).toBeNull();
  });

  it('computes the instant in Asia/Phnom_Penh (UTC+7, no DST)', () => {
    // Tuesday 09:00 local = 02:00 UTC
    const morning = new Date('2026-12-29T02:00:00Z');
    expect(nextReminderAt([2], '10:00', 'Asia/Phnom_Penh', morning)?.toISOString()).toBe(
      '2026-12-29T03:00:00.000Z',
    );

    // Tuesday 11:00 local = 04:00 UTC → next Tuesday
    const later = new Date('2026-12-29T04:00:00Z');
    expect(nextReminderAt([2], '10:00', 'Asia/Phnom_Penh', later)?.toISOString()).toBe(
      '2027-01-05T03:00:00.000Z',
    );

    // Wednesday 01:00 local = Tuesday 18:00 UTC → Wednesday 09:00 local is 02:00 UTC Wednesday
    const afterMidnight = new Date('2026-12-29T18:00:00Z');
    expect(nextReminderAt([3], '09:00', 'Asia/Phnom_Penh', afterMidnight)?.toISOString()).toBe(
      '2026-12-30T02:00:00.000Z',
    );
  });

  it('handles the spring-forward DST change in America/New_York', () => {
    // Saturday 13 Mar 2027 07:00 EST; DST starts Sunday 14 Mar 2027 at 02:00.
    const now = new Date('2027-03-13T12:00:00Z');
    // Sunday 09:00 is EDT (UTC-4) → 13:00 UTC.
    expect(nextReminderAt([7], '09:00', 'America/New_York', now)?.toISOString()).toBe(
      '2027-03-14T13:00:00.000Z',
    );
  });

  it('handles the fall-back DST change in America/New_York', () => {
    // Saturday 6 Nov 2027 08:00 EDT; DST ends Sunday 7 Nov 2027 at 02:00.
    const now = new Date('2027-11-06T12:00:00Z');
    // Sunday 09:00 is EST (UTC-5) → 14:00 UTC.
    expect(nextReminderAt([7], '09:00', 'America/New_York', now)?.toISOString()).toBe(
      '2027-11-07T14:00:00.000Z',
    );
  });

  it('defaults "now" to the current time and always returns a future instant', () => {
    const next = nextReminderAt([1, 2, 3, 4, 5, 6, 7], '23:59', 'UTC');
    expect(next).toBeInstanceOf(Date);
    expect(next!.getTime()).toBeGreaterThan(Date.now() - 1000);
  });
});

describe('display formatting in a timezone', () => {
  it('formatDateTime renders "Tue, 29 Dec, 10:00" in the given zone', () => {
    const instant = new Date('2026-12-29T03:00:00Z');
    expect(formatDateTime(instant, 'Asia/Phnom_Penh')).toBe('Tue, 29 Dec, 10:00');
    expect(formatDateTime(new Date('2026-12-29T23:30:00Z'), 'UTC')).toBe('Tue, 29 Dec, 23:30');
  });

  it('formatDayDate renders the long weekday and month', () => {
    const instant = new Date('2026-12-29T03:00:00Z');
    expect(formatDayDate(instant, 'Asia/Phnom_Penh')).toBe('Tuesday, 29 December');
    expect(formatDayDate(new Date('2026-12-28T20:00:00Z'), 'UTC')).toBe('Monday, 28 December');
  });
});

describe('sameUtcOffset', () => {
  const winter = new Date('2026-12-30T07:00:00Z');

  it('treats Cambodia and Bangkok as equivalent (both UTC+7, no DST)', () => {
    expect(sameUtcOffset('Asia/Phnom_Penh', 'Asia/Bangkok', winter)).toBe(true);
  });

  it('rejects zones with different current offsets', () => {
    expect(sameUtcOffset('Asia/Phnom_Penh', 'UTC', winter)).toBe(false);
    expect(sameUtcOffset('Asia/Phnom_Penh', 'Asia/Tokyo', winter)).toBe(false);
  });

  it('rejects zones whose offsets diverge seasonally', () => {
    expect(sameUtcOffset('Australia/Brisbane', 'Australia/Sydney', winter)).toBe(false);
  });

  it('returns false for an invalid timezone instead of throwing', () => {
    expect(sameUtcOffset('Not/AZone', 'UTC', winter)).toBe(false);
  });
});

describe('weekday helpers', () => {
  it('orders days Monday-first and drops duplicates/unknown values', () => {
    expect(orderedDays([5, 1, 3, 1, 9])).toEqual([1, 3, 5]);
    expect(orderedDays([])).toEqual([]);
  });

  it('labels ISO weekdays', () => {
    expect(weekdayLabel(1)).toBe('Mon');
    expect(weekdayLabel(7)).toBe('Sun');
    expect(weekdayLabel(3, 'long')).toBe('Wednesday');
    expect(weekdayLabel(8)).toBe('');
  });
});
