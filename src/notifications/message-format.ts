import type { IanaTimezone } from '../common/iana-timezone';
import type { Cents } from '../common/money';

const ZONE_LABELS = new Map<string, string>([
  ['LEFT_PEC', 'left pec'],
  ['RIGHT_PEC', 'right pec'],
  ['UPPER_BACK', 'upper back'],
  ['LOWER_BACK', 'lower back'],
  ['LEFT_ARM', 'left arm'],
  ['RIGHT_ARM', 'right arm'],
  ['LEFT_THIGH', 'left thigh'],
  ['RIGHT_THIGH', 'right thigh'],
  ['ASS', 'glutes'],
]);

const CENTS_PER_DOLLAR = 100;

export function zoneLabel(zone: string): string {
  return ZONE_LABELS.get(zone) ?? zone.toLowerCase().replaceAll('_', ' ');
}

export function formatAmount(amountCents: Cents): string {
  return `$${(amountCents / CENTS_PER_DOLLAR).toFixed(2)}`;
}

export function formatDateTime(date: Date, timeZone: IanaTimezone): string {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone }).format(date);
}
