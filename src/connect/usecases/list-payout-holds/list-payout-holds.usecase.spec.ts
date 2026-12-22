import { Logger } from '@nestjs/common';
import type { MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { NotFoundError } from '../../../common/domain-error';
import { athleteId as toAthleteId, raceEntryId as toRaceEntryId } from '../../../common/ids';
import { stripeConnectAccountId } from '../../../common/stripe-ids';
import type { ConnectReadiness } from '../../connect-status';
import { ListPayoutHoldsUsecase } from './list-payout-holds.usecase';
import { ListPayoutHoldsUsecaseDb, type HeldAuctionRow, type HeldEntryRow } from './list-payout-holds.usecase.db';

const athleteId = toAthleteId('athlete-1');
const now = new Date('2026-12-22T10:00:00.000Z');
const raceDate = new Date('2027-02-01T09:00:00.000Z');

const notStarted: ConnectReadiness = {
  stripeConnectAccountId: null,
  stripeConnectDetailsSubmitted: false,
  stripeConnectPayoutsEnabled: false,
};
const ready: ConnectReadiness = {
  stripeConnectAccountId: stripeConnectAccountId('acct_1'),
  stripeConnectDetailsSubmitted: true,
  stripeConnectPayoutsEnabled: true,
};

function scheduled(openAt: string, closeAt: string): HeldAuctionRow {
  return {
    status: 'SCHEDULED',
    outcome: null,
    openAt: new Date(openAt),
    closeAt: new Date(closeAt),
    reviewedAt: null,
  };
}

function approved(reviewedAt: string): HeldAuctionRow {
  return {
    status: 'CLOSED',
    outcome: 'PROOF_APPROVED',
    openAt: new Date('2026-12-01T00:00:00.000Z'),
    closeAt: new Date('2026-12-10T00:00:00.000Z'),
    reviewedAt: new Date(reviewedAt),
  };
}

function entry(id: string, auctions: HeldAuctionRow[]): HeldEntryRow {
  return { raceEntryId: toRaceEntryId(id), raceName: `Race ${id}`, raceDate, auctions };
}

describe('ListPayoutHoldsUsecase', () => {
  let db: DeepMockProxy<ListPayoutHoldsUsecaseDb>;
  let warn: MockInstance;
  let usecase: ListPayoutHoldsUsecase;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<ListPayoutHoldsUsecaseDb>();
    db.findHeldEntries.mockResolvedValue([]);
    usecase = new ListPayoutHoldsUsecase(db);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the athlete is not found', () => {
    beforeEach(() => {
      db.loadReadiness.mockResolvedValue(null);
    });

    it('throws athlete_not_found', async () => {
      await expect(usecase.execute(athleteId, now)).rejects.toThrow(NotFoundError);
      await expect(usecase.execute(athleteId, now)).rejects.toThrow('athlete_not_found');
    });

    it('logs a warning with the athlete id', async () => {
      await usecase.execute(athleteId, now).catch(() => undefined);

      expect(warn).toHaveBeenCalledWith('Athlete athlete-1 not found');
    });
  });

  describe('when the athlete is ready', () => {
    beforeEach(() => {
      db.loadReadiness.mockResolvedValue(ready);
    });

    it('returns no holds without querying auctions', async () => {
      await expect(usecase.execute(athleteId, now)).resolves.toEqual({ payoutStatus: 'READY', holds: [] });
      expect(db.findHeldEntries).not.toHaveBeenCalled();
    });
  });

  describe('when the athlete is not ready', () => {
    beforeEach(() => {
      db.loadReadiness.mockResolvedValue(notStarted);
    });

    describe('and nothing is held', () => {
      it('returns the status with no holds', async () => {
        await expect(usecase.execute(athleteId, now)).resolves.toEqual({ payoutStatus: 'NOT_STARTED', holds: [] });
        expect(db.findHeldEntries).toHaveBeenCalledWith(athleteId, now);
      });
    });

    describe('and an entry has scheduled and approved auctions', () => {
      beforeEach(() => {
        db.findHeldEntries.mockResolvedValue([
          entry('entry-1', [
            scheduled('2026-12-20T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
            approved('2026-12-15T00:00:00.000Z'),
            approved('2026-12-16T00:00:00.000Z'),
          ]),
        ]);
      });

      it('returns one hold per kind with the auction counts', async () => {
        const { holds } = await usecase.execute(athleteId, now);

        expect(holds.map((hold) => [hold.kind, hold.auctionCount])).toEqual([
          ['AWAITING_PAYOUT', 2],
          ['AWAITING_OPEN', 1],
        ]);
      });

      it('carries the race details', async () => {
        const { holds } = await usecase.execute(athleteId, now);

        expect(holds[0]).toMatchObject({ raceEntryId: 'entry-1', raceName: 'Race entry-1', raceDate });
      });
    });

    describe('and several auctions are held before open in one entry', () => {
      beforeEach(() => {
        db.findHeldEntries.mockResolvedValue([
          entry('entry-1', [
            scheduled('2026-12-21T00:00:00.000Z', '2026-12-30T00:00:00.000Z'),
            scheduled('2026-12-19T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
          ]),
        ]);
      });

      it('uses the earliest open time as since and the earliest close time as deadline', async () => {
        const { holds } = await usecase.execute(athleteId, now);

        expect(holds).toEqual([
          expect.objectContaining({
            kind: 'AWAITING_OPEN',
            auctionCount: 2,
            since: new Date('2026-12-19T00:00:00.000Z'),
            deadlineAt: new Date('2026-12-28T00:00:00.000Z'),
          }),
        ]);
      });
    });

    describe('and auctions await payout', () => {
      beforeEach(() => {
        db.findHeldEntries.mockResolvedValue([
          entry('entry-1', [approved('2026-12-16T00:00:00.000Z'), approved('2026-12-14T00:00:00.000Z')]),
        ]);
      });

      it('uses the earliest review time as since and no deadline', async () => {
        const { holds } = await usecase.execute(athleteId, now);

        expect(holds).toEqual([
          expect.objectContaining({
            kind: 'AWAITING_PAYOUT',
            auctionCount: 2,
            since: new Date('2026-12-14T00:00:00.000Z'),
            deadlineAt: null,
          }),
        ]);
      });
    });

    describe('and several entries are held', () => {
      beforeEach(() => {
        db.findHeldEntries.mockResolvedValue([
          entry('entry-b', [approved('2026-12-15T00:00:00.000Z')]),
          entry('entry-c', [approved('2026-12-10T00:00:00.000Z')]),
          entry('entry-a', [approved('2026-12-15T00:00:00.000Z')]),
        ]);
      });

      it('orders by since then entry id', async () => {
        const { holds } = await usecase.execute(athleteId, now);

        expect(holds.map((hold) => hold.raceEntryId)).toEqual(['entry-c', 'entry-a', 'entry-b']);
      });
    });
  });
});
