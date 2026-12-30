/**
 * Time helpers. Weekdays follow the backend convention: 1 = Monday … 7 = Sunday.
 * Everything is timezone-aware through Intl so reminders preview correctly in the
 * user's IANA timezone, including DST transitions.
 */

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

const WEEKDAY_NAMES: Record<number, { short: string; long: string }> = {
  1: { short: 'Mon', long: 'Monday' },
  2: { short: 'Tue', long: 'Tuesday' },
  3: { short: 'Wed', long: 'Wednesday' },
  4: { short: 'Thu', long: 'Thursday' },
  5: { short: 'Fri', long: 'Friday' },
  6: { short: 'Sat', long: 'Saturday' },
  7: { short: 'Sun', long: 'Sunday' },
};

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function weekdayLabel(day: number, style: 'short' | 'long' = 'short'): string {
  return WEEKDAY_NAMES[day]?.[style] ?? '';
}

export function orderedDays(days: readonly number[]): number[] {
  const set = new Set(days);
  return WEEKDAYS.filter((day) => set.has(day));
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** `"1h 05m"` for an hour or more, `"12m"` for a minute or more, otherwise `"45s"`. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '0s';
  }
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${pad2(minutes)}m`;
}

/** Parses `"HH:MM"` or an ISO timestamp (rendered in the browser's local time) into `"HH:MM"`. */
export function clockTime(value: string): string {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
  if (match) {
    return `${pad2(Number(match[1]))}:${match[2]}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** `"09:00 – 10:30"` — accepts `"HH:MM"` strings or ISO timestamps. */
export function formatTimeRange(start: string, end: string): string {
  return `${clockTime(start)} – ${clockTime(end)}`;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(tz, formatter);
  }
  return formatter;
}

function zonedParts(date: Date, tz: string): ZonedParts {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = formatterFor(tz);
  } catch {
    formatter = formatterFor('UTC');
  }
  const values: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      values[part.type] = Number(part.value);
    }
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    // Some engines render midnight as 24 even with h23; normalize it.
    hour: values.hour % 24,
    minute: values.minute,
    second: values.second,
  };
}

function utcOffsetMinutes(tz: string, date: Date): number {
  const values: Record<string, number> = {};
  for (const part of formatterFor(tz).formatToParts(date)) {
    if (part.type !== 'literal') {
      values[part.type] = Number(part.value);
    }
  }
  const asUtc = Date.UTC(
    values.year,
    values.month - 1,
    values.day,
    values.hour % 24,
    values.minute,
    values.second,
  );
  return Math.round((asUtc - date.getTime()) / 60_000);
}

/**
 * True when two IANA zones always share the same UTC offset (checked now and
 * six months out, so DST differences are caught). Windows maps Cambodia and
 * Thailand to the same `Asia/Bangkok` zone, so comparing offsets keeps a stored
 * `Asia/Phnom_Penh` label without changing any reminder times.
 */
export function sameUtcOffset(a: string, b: string, at: Date = new Date()): boolean {
  if (a === b) {
    return true;
  }
  try {
    for (const monthsAhead of [0, 6]) {
      const probe = new Date(at.getTime());
      probe.setUTCMonth(probe.getUTCMonth() + monthsAhead);
      if (utcOffsetMinutes(a, probe) !== utcOffsetMinutes(b, probe)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** ISO weekday (1 = Monday … 7 = Sunday) for a calendar date. */
function isoWeekdayOf(year: number, month: number, day: number): number {
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

function addCalendarDays(
  year: number,
  month: number,
  day: number,
  amount: number,
): { year: number; month: number; day: number } {
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

/** Converts a wall-clock date/time in `tz` to the matching UTC instant. */
function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  tz: string,
): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = zonedParts(new Date(guess), tz);
    const observed = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const offset = observed - guess;
    const next = target - offset;
    if (next === guess) {
      break;
    }
    guess = next;
  }
  return new Date(guess);
}

/** Today's calendar date (`YYYY-MM-DD`) in the given IANA timezone. */
export function localDateInTz(tz: string, date: Date = new Date()): string {
  const parts = zonedParts(date, tz);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/** Local wall-clock parts for `date` in `tz` (used for greetings). */
export function localTimeInTz(tz: string, date: Date = new Date()): { hour: number; minute: number } {
  const parts = zonedParts(date, tz);
  return { hour: parts.hour, minute: parts.minute };
}

/**
 * The next instant after `now` at which a routine ending at `endTime` (`"HH:MM"`)
 * on one of `days` occurs in timezone `tz`. Returns null when no day is selected
 * or the time is invalid.
 */
export function nextReminderAt(
  days: number[],
  endTime: string,
  tz: string,
  now: Date = new Date(),
): Date | null {
  const daySet = new Set(
    days.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7),
  );
  if (daySet.size === 0) {
    return null;
  }

  const match = /^(\d{1,2}):(\d{2})$/.exec(endTime.trim());
  if (!match) {
    return null;
  }
  const endHour = Number(match[1]);
  const endMinute = Number(match[2]);
  if (endHour > 23 || endMinute > 59) {
    return null;
  }

  const localNow = zonedParts(now, tz);
  for (let offset = 0; offset <= 7; offset += 1) {
    const date = addCalendarDays(localNow.year, localNow.month, localNow.day, offset);
    if (!daySet.has(isoWeekdayOf(date.year, date.month, date.day))) {
      continue;
    }
    const candidate = zonedToUtc(date.year, date.month, date.day, endHour, endMinute, tz);
    if (candidate.getTime() > now.getTime()) {
      return candidate;
    }
  }
  return null;
}

/** `"Tue, 29 Dec, 10:00"` in the given timezone. */
export function formatDateTime(date: Date, tz: string): string {
  const parts = zonedParts(date, tz);
  const weekday = weekdayLabel(isoWeekdayOf(parts.year, parts.month, parts.day), 'short');
  return `${weekday}, ${parts.day} ${MONTH_NAMES[parts.month - 1].slice(0, 3)}, ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/** `"Tuesday, 29 December"` in the given timezone. */
export function formatDayDate(date: Date, tz: string): string {
  const parts = zonedParts(date, tz);
  const weekday = weekdayLabel(isoWeekdayOf(parts.year, parts.month, parts.day), 'long');
  return `${weekday}, ${parts.day} ${MONTH_NAMES[parts.month - 1]}`;
}
