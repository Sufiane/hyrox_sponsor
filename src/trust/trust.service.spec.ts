import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { TrustService } from './trust.service';
import { StrikeDb } from './strike.db';
import { TrustScoreEventDb } from './trust-score-event.db';
import { NotFoundError } from '../common/domain-error';
import { staffId, strikeId, type AthleteId } from '../common/ids';
import { ReverseStrikeUsecase } from './usecases/reverse-strike/reverse-strike.usecase';

describe('TrustService', () => {
  let strikeDb: DeepMockProxy<StrikeDb>;
  let trustScoreEventDb: DeepMockProxy<TrustScoreEventDb>;
  let reverseStrike: DeepMockProxy<ReverseStrikeUsecase>;
  let service: TrustService;

  beforeEach(async () => {
    strikeDb = mockDeep<StrikeDb>();
    trustScoreEventDb = mockDeep<TrustScoreEventDb>();
    reverseStrike = mockDeep<ReverseStrikeUsecase>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TrustService,
        { provide: StrikeDb, useValue: strikeDb },
        { provide: TrustScoreEventDb, useValue: trustScoreEventDb },
        { provide: ReverseStrikeUsecase, useValue: reverseStrike },
      ],
    }).compile();
    service = moduleRef.get(TrustService);
  });

  describe('getActiveStrikeCount', () => {
    describe('when the db reports active strikes', () => {
      beforeEach(() => {
        strikeDb.countActiveByAthlete.mockResolvedValue(2);
      });

      // The excluded-from-count filtering lives in the SQL query, which unit tests here do not cover.
      it('returns the count the db reports', async () => {
        const result = await service.getActiveStrikeCount('athlete-1' as AthleteId);

        expect(strikeDb.countActiveByAthlete).toHaveBeenCalledWith('athlete-1');
        expect(result).toBe(2);
      });
    });

    describe('when the db reports no active strikes', () => {
      beforeEach(() => {
        strikeDb.countActiveByAthlete.mockResolvedValue(0);
      });

      it('returns zero', async () => {
        const result = await service.getActiveStrikeCount('athlete-1' as AthleteId);

        expect(result).toBe(0);
      });
    });
  });

  describe('getScoreHistory', () => {
    const events = [{ id: 'event-1', oldValue: 50, newValue: 45 }];

    beforeEach(() => {
      trustScoreEventDb.findByAthlete.mockResolvedValue(events as never);
    });

    it('delegates to TrustScoreEventDb', async () => {
      const result = await service.getScoreHistory('athlete-1' as AthleteId);

      expect(result).toEqual(events);
    });
  });

  describe('listStrikes', () => {
    const bannedAt = new Date('2026-12-01T00:00:00Z');
    const strikes = [{ id: 'strike-1', reason: 'proof_missed_deadline', auctionId: 'auction-1' }];

    describe('when the athlete exists', () => {
      beforeEach(() => {
        strikeDb.findAthleteSummary.mockResolvedValue({ isBanned: true, bannedAt, banReason: 'strike_limit' });
        strikeDb.findByAthlete.mockResolvedValue(strikes as never);
        strikeDb.countActiveByAthlete.mockResolvedValue(2);
      });

      it('returns the strikes with the live count and ban state', async () => {
        const result = await service.listStrikes('athlete-1' as AthleteId);

        expect(result).toEqual({
          strikes,
          activeCount: 2,
          isBanned: true,
          bannedAt,
          banReason: 'strike_limit',
        });
      });
    });

    describe('when the athlete does not exist', () => {
      let warn: ReturnType<typeof vi.spyOn>;

      beforeEach(() => {
        warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        strikeDb.findAthleteSummary.mockResolvedValue(null);
      });

      afterEach(() => {
        warn.mockRestore();
      });

      it('throws athlete_not_found', async () => {
        await expect(service.listStrikes('athlete-1' as AthleteId)).rejects.toThrow(NotFoundError);
        await expect(service.listStrikes('athlete-1' as AthleteId)).rejects.toThrow('athlete_not_found');
      });

      it('logs a warning with the id', async () => {
        await service.listStrikes('athlete-1' as AthleteId).catch(() => undefined);

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('athlete-1'));
      });
    });
  });

  describe('reverseStrike', () => {
    it('delegates to the reverse usecase', async () => {
      reverseStrike.execute.mockResolvedValue(undefined);

      await service.reverseStrike(strikeId('strike-1'), staffId('staff-1'));

      expect(reverseStrike.execute).toHaveBeenCalledWith({
        strikeId: 'strike-1',
        staffId: 'staff-1',
      });
    });
  });
});
