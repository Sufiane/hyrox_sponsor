export function formatInstant(iso: string): string {
  const stamp = new Date(iso);

  if (Number.isNaN(stamp.getTime())) {
    return '';
  }

  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(stamp);
  const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(stamp);

  return `${day}, ${hour}`;
}
