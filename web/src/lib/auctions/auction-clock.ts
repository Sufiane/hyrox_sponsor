const SECOND_MS = 1000;
const MINUTE_S = 60;
const HOUR_S = 3600;
const DAY_S = 86_400;
const MINUTE_MARKS: readonly number[] = [30, 15, 10, 5, 3, 2, 1];
const SECOND_MARKS: readonly number[] = [30, 10];

export function clockOffsetMs(serverNowIso: string, receivedAtMs: number, roundTripMs: number): number {
  return Date.parse(serverNowIso) - (receivedAtMs - roundTripMs / 2);
}

export function remainingMs(targetIso: string, nowMs: number, offsetMs: number): number {
  return Date.parse(targetIso) - (nowMs + offsetMs);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function countdownText(ms: number): string {
  if (ms <= 0) {
    return 'Closing';
  }

  const totalSeconds = Math.ceil(ms / SECOND_MS);
  const days = Math.floor(totalSeconds / DAY_S);
  const hours = Math.floor((totalSeconds % DAY_S) / HOUR_S);
  const minutes = Math.floor((totalSeconds % HOUR_S) / MINUTE_S);
  const seconds = totalSeconds % MINUTE_S;

  if (days > 0) {
    return `${days}d ${pad(hours)}h`;
  }

  if (hours > 0) {
    return `${pad(hours)}h ${pad(minutes)}m`;
  }

  if (minutes > 0) {
    return `${pad(minutes)}m ${pad(seconds)}s`;
  }

  return `00:${pad(seconds)}`;
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

export function countdownAnnouncement(ms: number): string | null {
  if (ms <= 0) {
    return null;
  }

  const totalSeconds = Math.ceil(ms / SECOND_MS);

  if (totalSeconds >= DAY_S) {
    return totalSeconds % DAY_S === 0 ? `${plural(totalSeconds / DAY_S, 'day')} remaining` : null;
  }

  if (totalSeconds >= HOUR_S) {
    return totalSeconds % HOUR_S === 0 ? `${plural(totalSeconds / HOUR_S, 'hour')} remaining` : null;
  }

  if (totalSeconds >= MINUTE_S) {
    const minutes = totalSeconds / MINUTE_S;

    return totalSeconds % MINUTE_S === 0 && MINUTE_MARKS.includes(minutes)
      ? `${plural(minutes, 'minute')} remaining`
      : null;
  }

  return SECOND_MARKS.includes(totalSeconds) ? `${plural(totalSeconds, 'second')} remaining` : null;
}
