import type { PublicAuctionStatus } from '@hyrox-sponsor/shared/public-auction';
import { BADGE_BASE_CLASS, BADGE_NEUTRAL_CLASS, BADGE_SUCCESS_CLASS, BADGE_WARN_CLASS } from '../ui/ui-classes.ts';

const LABELS: Record<PublicAuctionStatus, string> = {
  SCHEDULED: 'Upcoming',
  OPEN: 'Open',
  CLOSED: 'Closed',
};

const BADGE_CLASSES: Record<PublicAuctionStatus, string> = {
  SCHEDULED: BADGE_WARN_CLASS,
  OPEN: BADGE_SUCCESS_CLASS,
  CLOSED: BADGE_NEUTRAL_CLASS,
};

export function auctionStatusLabel(status: PublicAuctionStatus): string {
  return LABELS[status];
}

export function auctionStatusBadgeClass(status: PublicAuctionStatus): string {
  return `${BADGE_BASE_CLASS} ${BADGE_CLASSES[status]}`;
}

export function formatAuctionTime(iso: string, timezone: string): string {
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  };

  try {
    return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: timezone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(iso));
  }
}
