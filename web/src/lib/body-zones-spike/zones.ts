import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';

export type ZoneAvailability = 'sponsored' | 'available';

export interface DemoZone {
  zone: BodyZone;
  label: string;
  availability: ZoneAvailability;
  sponsorName: string | null;
  priceDollars: number;
}

export interface ZonePrototypeProps {
  selected: BodyZone | null;
  hovered: BodyZone | null;
  onselect: (zone: BodyZone) => void;
  onhover: (zone: BodyZone | null) => void;
}

const DEMO_SPONSORS: Partial<Record<BodyZone, string>> = {
  LEFT_PEC: 'NORDIC FUEL',
  RIGHT_ARM: 'APEX SOCIAL',
  LEFT_THIGH: 'STRIDE LABS',
};

const DEMO_PRICES: Record<BodyZone, number> = {
  LEFT_PEC: 250,
  RIGHT_PEC: 180,
  UPPER_BACK: 220,
  LOWER_BACK: 90,
  LEFT_ARM: 120,
  RIGHT_ARM: 140,
  LEFT_THIGH: 200,
  RIGHT_THIGH: 200,
  ASS: 75,
};

export const DEMO_ZONES: DemoZone[] = BODY_ZONES.map((zone) => {
  const sponsorName = DEMO_SPONSORS[zone] ?? null;

  return {
    zone,
    label: BODY_ZONE_LABELS[zone],
    availability: sponsorName == null ? 'available' : 'sponsored',
    sponsorName,
    priceDollars: DEMO_PRICES[zone],
  };
});

export function demoZone(zone: BodyZone): DemoZone {
  const found = DEMO_ZONES.find((candidate) => candidate.zone === zone);

  if (found == null) {
    throw new Error(`unknown demo zone ${zone}`);
  }

  return found;
}

export function zoneStatusText(zone: BodyZone): string {
  const info = demoZone(zone);

  if (info.availability === 'sponsored') {
    return `Sponsored by ${info.sponsorName ?? ''}`;
  }

  return `Available, $${info.priceDollars}`;
}

export function zoneAccessibleName(zone: BodyZone, viewLabel: string): string {
  return `${demoZone(zone).label}, ${viewLabel.toLowerCase()}, ${zoneStatusText(zone)}`;
}
