import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId, type RaceId } from '../common/ids';
import type { Cents } from '../common/money';
import type { Seconds } from '../common/seconds';
import type { TrustScore } from '../common/trust-score';
import { TrustScoreService } from '../trust/trust-score.service';
import type { ProfileEntryRecord } from './public-athletes.db';
import { PublicAthletesController } from './public-athletes.controller';
import { PublicAthletesDb } from './public-athletes.db';
import { PublicAthletesService } from './public-athletes.service';

const forbiddenKey =
  /email|bib|photo|proof|password|stripe|strike|ban(?!d)|reason|isAdult|reviewed|athleteId|document/i;

function collectKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectKeys(item));
  }

  if (value instanceof Date || value === null || typeof value !== 'object') {
    return [];
  }

  return Object.entries(value).flatMap(([key, nested]) => [key, ...collectKeys(nested)]);
}

function entry(result: ProfileEntryRecord['result']): ProfileEntryRecord {
  return {
    raceId: 'race-1' as RaceId,
    raceName: 'Hyrox Chicago',
    location: 'Chicago',
    date: new Date('2026-09-01T10:00:00Z'),
    timezone: 'America/Chicago',
    division: 'SINGLE_OPEN_MEN',
    result,
  };
}

describe('public athlete profile contract', () => {
  const id = athleteId('athlete-1');
  let db: DeepMockProxy<PublicAthletesDb>;
  let trust: DeepMockProxy<TrustScoreService>;
  let controller: PublicAthletesController;

  beforeEach(() => {
    db = mockDeep<PublicAthletesDb>();
    trust = mockDeep<TrustScoreService>();
    controller = new PublicAthletesController(new PublicAthletesService(db, trust));
    trust.getPublicForAthlete.mockResolvedValue({ score: 65 as TrustScore, band: 'good' });
  });

  describe('when the athlete has a verified result', () => {
    beforeEach(() => {
      db.findProfile.mockResolvedValue({
        name: 'Sam Kowalski',
        country: null,
        lifetimeSponsorshipCents: 1_250_000 as Cents,
        entries: [entry({ finishTimeSeconds: 4_321 as Seconds, verified: true })],
      });
    });

    it('exposes exactly the public keys at every level', async () => {
      const body = await controller.get({ athleteId: id });

      expect(Object.keys(body).sort()).toEqual(
        ['country', 'displayName', 'entries', 'entriesTruncated', 'lifetimeSponsorshipCents', 'trust'].sort(),
      );
      expect(Object.keys(body.trust).sort()).toEqual(['band', 'score']);
      expect(Object.keys(body.entries[0]).sort()).toEqual(
        ['date', 'division', 'location', 'raceId', 'raceName', 'result', 'timezone'].sort(),
      );
      expect(Object.keys(body.entries[0].result ?? {}).sort()).toEqual(['finishTimeSeconds', 'verified']);
    });

    it('carries no forbidden key anywhere', async () => {
      const body = await controller.get({ athleteId: id });

      expect(collectKeys(body).filter((key) => forbiddenKey.test(key))).toEqual([]);
    });

    it('never exposes the opt-in flag', async () => {
      const body = await controller.get({ athleteId: id });

      expect(collectKeys(body)).not.toContain('countryPublic');
    });
  });

  describe('when the entry has no public result', () => {
    beforeEach(() => {
      db.findProfile.mockResolvedValue({
        name: 'Sam Kowalski',
        country: null,
        lifetimeSponsorshipCents: 0 as Cents,
        entries: [entry(null)],
      });
    });

    it('serializes result as null', async () => {
      const body = await controller.get({ athleteId: id });

      expect(body.entries[0].result).toBeNull();
    });
  });
});
