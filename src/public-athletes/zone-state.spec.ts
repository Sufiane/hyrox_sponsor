import { auctionId } from '../common/ids';
import { ZONE_ORDER } from '../zones/zone-order';
import { buildZones, zoneStateOf, type AuctionOutcomeValue, type AuctionZoneRow } from './zone-state';
import type { PublicZoneState } from './dto/public-athlete-profile-response';

function row(overrides: Partial<AuctionZoneRow> = {}): AuctionZoneRow {
  return {
    auctionId: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    status: 'SCHEDULED',
    outcome: 'PENDING',
    hasLeader: false,
    ...overrides,
  };
}

const closedWithLeader: [AuctionOutcomeValue, PublicZoneState][] = [
  ['PENDING', 'held'],
  ['PAYMENT_PENDING', 'held'],
  ['PAYMENT_ACTION_REQUIRED', 'held'],
  ['AWAITING_PROOF', 'sponsored'],
  ['PROOF_APPROVED', 'sponsored'],
  ['COMPLETED', 'sponsored'],
  ['DISPUTED', 'sponsored'],
  ['NO_SALE', 'available'],
  ['REFUNDED', 'available'],
  ['FORFEITED_FEE', 'available'],
  ['PAYMENT_FAILED', 'available'],
];

describe('zoneStateOf', () => {
  describe('when the auction is scheduled', () => {
    it.each([true, false])('is available (leader %s)', (hasLeader) => {
      expect(zoneStateOf(row({ status: 'SCHEDULED', hasLeader }))).toBe('available');
    });
  });

  describe('when the auction is open', () => {
    describe('without a leading bid', () => {
      it('is available', () => {
        expect(zoneStateOf(row({ status: 'OPEN', hasLeader: false }))).toBe('available');
      });
    });

    describe('with a leading bid', () => {
      it('is held', () => {
        expect(zoneStateOf(row({ status: 'OPEN', hasLeader: true }))).toBe('held');
      });
    });
  });

  describe('when the auction is closed with a leading bid', () => {
    it.each(closedWithLeader)('maps %s to %s', (outcome, expected) => {
      expect(zoneStateOf(row({ status: 'CLOSED', outcome, hasLeader: true }))).toBe(expected);
    });
  });

  describe('when the auction is closed without a leading bid', () => {
    it.each(closedWithLeader)('maps %s without leader', (outcome, withLeader) => {
      const expected = withLeader === 'sponsored' ? 'sponsored' : 'available';

      expect(zoneStateOf(row({ status: 'CLOSED', outcome, hasLeader: false }))).toBe(expected);
    });
  });
});

describe('buildZones', () => {
  describe('when there are no rows', () => {
    it('returns nine available zones in order', () => {
      expect(buildZones([])).toEqual(ZONE_ORDER.map((zone) => ({ zone, state: 'available', auctionId: null })));
    });
  });

  describe('when rows cover some zones', () => {
    it('keeps ZONE_ORDER and defaults missing zones to available', () => {
      const zones = buildZones([
        row({ zone: 'ASS', status: 'CLOSED', outcome: 'COMPLETED', hasLeader: true }),
        row({ zone: 'RIGHT_PEC', status: 'OPEN', hasLeader: true }),
      ]);

      expect(zones.map((entry) => entry.zone)).toEqual([...ZONE_ORDER]);
      expect(zones).toHaveLength(9);
      expect(zones.find((entry) => entry.zone === 'ASS')?.state).toBe('sponsored');
      expect(zones.find((entry) => entry.zone === 'RIGHT_PEC')?.state).toBe('held');
      expect(zones.find((entry) => entry.zone === 'LEFT_PEC')?.state).toBe('available');
    });
  });

  describe('when a zone has an auction row', () => {
    it('carries its auction id and null for the others', () => {
      const zones = buildZones([row({ zone: 'ASS', auctionId: auctionId('auction-9') })]);

      expect(zones.find((entry) => entry.zone === 'ASS')?.auctionId).toBe('auction-9');
      expect(zones.find((entry) => entry.zone === 'LEFT_PEC')?.auctionId).toBeNull();
    });
  });

  describe('when rows expose only zone, state and auctionId', () => {
    it('returns just those keys', () => {
      expect(Object.keys(buildZones([row()])[0]).sort()).toEqual(['auctionId', 'state', 'zone']);
    });
  });
});
