import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
import type { AthleteProfile, ProfileEntry, ProfileZone, ZoneState } from './athlete-profile-api.ts';

export function fixtureZones(
  overrides: Partial<Record<BodyZone, ZoneState>> = {},
  auctionIds: Partial<Record<BodyZone, string>> = {},
): ProfileZone[] {
  return BODY_ZONES.map((zone) => ({
    zone,
    state: overrides[zone] ?? 'available',
    auctionId: auctionIds[zone] ?? null,
  }));
}

export function fixtureEntry(overrides: Partial<ProfileEntry> = {}): ProfileEntry {
  return {
    raceId: 'race-1',
    raceName: 'Hyrox Berlin',
    location: 'Berlin',
    date: '2999-01-01T09:00:00.000Z',
    timezone: 'Europe/Berlin',
    division: 'SINGLE_OPEN_MEN',
    result: null,
    zones: fixtureZones(),
    ...overrides,
  };
}

export function fixtureProfile(overrides: Partial<AthleteProfile> = {}): AthleteProfile {
  return {
    displayName: 'Sam K.',
    country: 'ES',
    trust: { score: 65, band: 'good' },
    lifetimeSponsorshipCents: 1_250_000,
    entriesTruncated: false,
    entries: [
      fixtureEntry({
        raceId: 'race-paris',
        raceName: 'Hyrox Paris',
        location: 'Paris',
        date: '2999-03-14T09:00:00.000Z',
        timezone: 'Europe/Paris',
        zones: fixtureZones({ LEFT_PEC: 'sponsored', RIGHT_ARM: 'held' }),
      }),
      fixtureEntry({
        raceId: 'race-berlin',
        raceName: 'Hyrox Berlin',
        date: '2999-01-18T09:00:00.000Z',
        zones: fixtureZones({ UPPER_BACK: 'sponsored', LEFT_THIGH: 'sponsored', ASS: 'held', LEFT_PEC: 'held' }),
      }),
      fixtureEntry({
        raceId: 'race-chicago',
        raceName: 'Hyrox Chicago',
        location: 'Chicago',
        date: '2025-09-01T10:00:00.000Z',
        timezone: 'America/Chicago',
        result: { finishTimeSeconds: 4321, verified: true },
        zones: null,
      }),
    ],
    ...overrides,
  };
}
