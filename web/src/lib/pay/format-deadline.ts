interface DeadlineOptions {
  locale?: string;
  timeZone?: string;
}

export function formatDeadline(iso: string, options: DeadlineOptions = {}): string {
  const instant = new Date(iso);

  if (Number.isNaN(instant.getTime())) {
    return iso;
  }

  return new Intl.DateTimeFormat(options.locale ?? 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone: options.timeZone,
  }).format(instant);
}
