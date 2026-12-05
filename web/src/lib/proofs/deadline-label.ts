const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface DeadlineLabel {
  text: string;
  passed: boolean;
}

function unit(count: number, name: string): string {
  return `${count} ${name}${count === 1 ? '' : 's'}`;
}

export function deadlineLabel(deadlineIso: string, now: Date): DeadlineLabel {
  const remaining = new Date(deadlineIso).getTime() - now.getTime();

  if (remaining <= 0) {
    return { text: 'Deadline passed', passed: true };
  }

  const days = Math.floor(remaining / DAY);
  const hours = Math.floor((remaining % DAY) / HOUR);
  const minutes = Math.floor((remaining % HOUR) / MINUTE);

  if (days > 0) {
    return { text: `${unit(days, 'day')} ${unit(hours, 'hour')} left`, passed: false };
  }

  if (hours > 0) {
    return { text: `${unit(hours, 'hour')} ${unit(minutes, 'minute')} left`, passed: false };
  }

  if (minutes > 0) {
    return { text: `${unit(minutes, 'minute')} left`, passed: false };
  }

  return { text: 'Less than a minute left', passed: false };
}
