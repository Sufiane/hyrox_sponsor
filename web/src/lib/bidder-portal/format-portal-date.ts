function format(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(iso));
}

export function formatPortalDate(iso: string): string {
  return format(iso, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatPortalDateTime(iso: string): string {
  return `${format(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })} UTC`;
}
