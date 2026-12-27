const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;
const OFFSET_PATTERN = /^GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?$/;
const MINUTE_MS = 60_000;

export interface LocalRaceTime {
  date: string;
  time: string;
}

function offsetMinutes(instantMs: number, timezone: string): number | null {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'longOffset' }).formatToParts(
    new Date(instantMs),
  );
  const label = parts.find((part) => part.type === 'timeZoneName')?.value ?? '';
  const match = OFFSET_PATTERN.exec(label);

  if (match == null) {
    return null;
  }

  if (match[1] == null) {
    return 0;
  }

  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);

  return match[1] === '-' ? -minutes : minutes;
}

function formatOffset(totalMinutes: number): string {
  const sign = totalMinutes < 0 ? '-' : '+';
  const absolute = Math.abs(totalMinutes);
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0');
  const minutes = String(absolute % 60).padStart(2, '0');

  return `${sign}${hours}:${minutes}`;
}

function localAsUtcMs(date: string, time: string): number | null {
  const dateMatch = DATE_PATTERN.exec(date);
  const timeMatch = TIME_PATTERN.exec(time);

  if (dateMatch == null || timeMatch == null) {
    return null;
  }

  const [year, month, day] = [Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3])];
  const [hour, minute] = [Number(timeMatch[1]), Number(timeMatch[2])];
  const stamp = new Date(Date.UTC(year, month - 1, day, hour, minute));

  const roundTrips =
    stamp.getUTCFullYear() === year &&
    stamp.getUTCMonth() === month - 1 &&
    stamp.getUTCDate() === day &&
    stamp.getUTCHours() === hour &&
    stamp.getUTCMinutes() === minute;

  return roundTrips ? stamp.getTime() : null;
}

export type RaceInstantCheck = { ok: true; value: string } | { ok: false; reason: 'invalid' | 'gap' | 'ambiguous' };

const DAY_MINUTES = 1_440;

function validOffsets(localMs: number, timezone: string): number[] | null {
  const around = [-DAY_MINUTES, DAY_MINUTES].map((shift) => offsetMinutes(localMs + shift * MINUTE_MS, timezone));

  if (around.some((offset) => offset == null)) {
    return null;
  }

  const candidates = [...new Set(around as number[])];

  return candidates.filter((offset) => offsetMinutes(localMs - offset * MINUTE_MS, timezone) === offset);
}

export function checkRaceInstant(input: { date: string; time: string; timezone: string }): RaceInstantCheck {
  const localMs = localAsUtcMs(input.date, input.time);

  if (localMs == null) {
    return { ok: false, reason: 'invalid' };
  }

  let offsets: number[] | null;

  try {
    offsets = validOffsets(localMs, input.timezone);
  } catch {
    return { ok: false, reason: 'invalid' };
  }

  if (offsets == null) {
    return { ok: false, reason: 'invalid' };
  }

  if (offsets.length === 0) {
    return { ok: false, reason: 'gap' };
  }

  if (offsets.length > 1) {
    return { ok: false, reason: 'ambiguous' };
  }

  return { ok: true, value: `${input.date}T${input.time}:00${formatOffset(offsets[0])}` };
}

export function toRaceInstant(input: { date: string; time: string; timezone: string }): string | null {
  const check = checkRaceInstant(input);

  return check.ok ? check.value : null;
}

function pickPart(parts: Intl.DateTimeFormatPart[], type: string): string {
  return parts.find((part) => part.type === type)?.value ?? '';
}

export function fromRaceInstant(iso: string, timezone: string): LocalRaceTime {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(iso));
    return {
      date: `${pickPart(parts, 'year')}-${pickPart(parts, 'month')}-${pickPart(parts, 'day')}`,
      time: `${pickPart(parts, 'hour')}:${pickPart(parts, 'minute')}`,
    };
  } catch {
    return { date: '', time: '' };
  }
}
