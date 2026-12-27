import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId, auctionId, raceEntryId, type RaceId } from '../common/ids';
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

function entry(
  result: ProfileEntryRecord['result'],
  auctions: ProfileEntryRecord['auctions'] = null,
): ProfileEntryRecord {
  return {
    raceEntryId: raceEntryId('entry-secret-1'),
    raceId: 'race-1' as RaceId,
    raceName: 'Hyrox Chicago',
    location: 'Chicago',
    date: new Date('2026-09-01T10:00:00Z'),
    timezone: 'America/Chicago',
    division: 'SINGLE_OPEN_MEN',
    result,
    auctions,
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
        ['date', 'division', 'location', 'raceId', 'raceName', 'result', 'timezone', 'zones'].sort(),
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

  describe('when the entry is upcoming with mixed auction states', () => {
    beforeEach(() => {
      db.findProfile.mockResolvedValue({
        name: 'Sam Kowalski',
        country: null,
        lifetimeSponsorshipCents: 0 as Cents,
        entries: [
          entry(null, [
            {
              auctionId: auctionId('auction-1'),
              zone: 'LEFT_PEC',
              status: 'CLOSED',
              outcome: 'AWAITING_PROOF',
              hasLeader: true,
            },
            {
              auctionId: auctionId('auction-2'),
              zone: 'RIGHT_PEC',
              status: 'OPEN',
              outcome: 'PENDING',
              hasLeader: true,
            },
            {
              auctionId: auctionId('auction-3'),
              zone: 'ASS',
              status: 'SCHEDULED',
              outcome: 'PENDING',
              hasLeader: false,
            },
          ]),
        ],
      });
    });

    it('exposes zones with only zone, state and auctionId keys', async () => {
      const body = await controller.get({ athleteId: id });

      expect(body.entries[0].zones).toHaveLength(9);

      for (const item of body.entries[0].zones ?? []) {
        expect(Object.keys(item).sort()).toEqual(['auctionId', 'state', 'zone']);
        expect(['available', 'held', 'sponsored']).toContain(item.state);
      }
    });

    it('exposes the auction id of zones with an auction and null otherwise', async () => {
      const body = await controller.get({ athleteId: id });
      const byZone = new Map((body.entries[0].zones ?? []).map((item) => [item.zone, item.auctionId]));

      expect(byZone.get('LEFT_PEC')).toBe('auction-1');
      expect(byZone.get('RIGHT_PEC')).toBe('auction-2');
      expect(byZone.get('LOWER_BACK')).toBeNull();
    });

    it('leaks no amount, bid, floor, bidder, auction or raceEntry key', async () => {
      const body = await controller.get({ athleteId: id });
      const keys = collectKeys(JSON.parse(JSON.stringify(body)));

      expect(keys.filter((key) => forbiddenKey.test(key))).toEqual([]);
      expect(keys.filter((key) => /amount|bid|floor|bidder|auction(?!Id$)|raceEntry/i.test(key))).toEqual([]);
    });
  });

  describe('when the entry is past', () => {
    beforeEach(() => {
      db.findProfile.mockResolvedValue({
        name: 'Sam Kowalski',
        country: null,
        lifetimeSponsorshipCents: 0 as Cents,
        entries: [entry(null)],
      });
    });

    it('serializes zones as null', async () => {
      const body = await controller.get({ athleteId: id });

      expect(body.entries[0].zones).toBeNull();
    });
  });
});
