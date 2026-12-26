import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';

export type ZoneAvailability = 'sponsored' | 'held' | 'available';
export type BodyView = 'front' | 'back';

export interface SpotlightZone {
  zone: BodyZone;
  availability: ZoneAvailability;
  sponsorName: string | null;
}

export const ZONE_VIEW: Record<BodyZone, BodyView> = {
  LEFT_PEC: 'front',
  RIGHT_PEC: 'front',
  LEFT_ARM: 'front',
  RIGHT_ARM: 'front',
  LEFT_THIGH: 'front',
  RIGHT_THIGH: 'front',
  UPPER_BACK: 'back',
  LOWER_BACK: 'back',
  ASS: 'back',
};

export const AVAILABLE_SPOTLIGHT_ZONES: readonly SpotlightZone[] = BODY_ZONES.map((zone) => ({
  zone,
  availability: 'available',
  sponsorName: null,
}));

export function zoneStatusText(entry: SpotlightZone): string {
  if (entry.availability === 'sponsored') {
    return entry.sponsorName == null ? 'Sponsored' : `Sponsored by ${entry.sponsorName}`;
  }

  if (entry.availability === 'held') {
    return 'Leading bid held';
  }

  return 'Available';
}

export function zoneAccessibleName(entry: SpotlightZone): string {
  return `${BODY_ZONE_LABELS[entry.zone]}, ${ZONE_VIEW[entry.zone]}, ${zoneStatusText(entry)}`;
}

export function normalizeZones(zones: readonly SpotlightZone[]): SpotlightZone[] {
  return BODY_ZONES.map((zone) => {
    const found = zones.find((candidate) => candidate.zone === zone);

    return found ?? { zone, availability: 'available', sponsorName: null };
  });
}

export interface ProfileZoneLike {
  zone: BodyZone;
  state: ZoneAvailability;
}

export function spotlightZonesFromProfile(zones: readonly ProfileZoneLike[]): SpotlightZone[] {
  return zones.map((entry) => ({ zone: entry.zone, availability: entry.state, sponsorName: null }));
}
