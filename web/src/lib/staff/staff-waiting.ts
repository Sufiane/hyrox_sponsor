const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function waitingDuration(submittedAt: string, now: Date): string {
  const elapsedMs = Math.max(0, now.getTime() - new Date(submittedAt).getTime());

  if (elapsedMs < HOUR_MS) {
    return `${Math.floor(elapsedMs / MINUTE_MS)}m`;
  }

  if (elapsedMs < DAY_MS) {
    return `${Math.floor(elapsedMs / HOUR_MS)}h`;
  }

  return `${Math.floor(elapsedMs / DAY_MS)}d`;
}
