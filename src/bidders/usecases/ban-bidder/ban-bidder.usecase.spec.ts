import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { NotFoundError } from '../../../common/domain-error';
import { bidderId, staffId } from '../../../common/ids';
import { BanBidderUsecase } from './ban-bidder.usecase';
import { BanBidderUsecaseDb } from './ban-bidder.usecase.db';

const NOW = new Date('2027-01-01T12:00:00Z');
const DAY_MS = 86_400_000;

describe('BanBidderUsecase', () => {
  let db: DeepMockProxy<BanBidderUsecaseDb>;
  let usecase: BanBidderUsecase;
  let warn: MockInstance;
  let log: MockInstance;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    db = mockDeep<BanBidderUsecaseDb>();
    const moduleRef = await Test.createTestingModule({
      providers: [BanBidderUsecase, { provide: BanBidderUsecaseDb, useValue: db }],
    }).compile();
    usecase = moduleRef.get(BanBidderUsecase);
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
    log.mockRestore();
  });

  describe('when the bidder does not exist', () => {
    beforeEach(() => {
      db.ban.mockResolvedValue(false);
    });

    it('throws bidder_not_found', async () => {
      await expect(
        usecase.execute({ bidderId: bidderId('bidder-1'), staffId: staffId('staff-1'), durationDays: undefined }),
      ).rejects.toThrow(NotFoundError);
    });

    it('logs a warning with the id', async () => {
      await usecase
        .execute({ bidderId: bidderId('bidder-1'), staffId: staffId('staff-1'), durationDays: undefined })
        .catch(() => undefined);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('bidder-1'));
    });
  });

  describe('when durationDays is absent', () => {
    beforeEach(() => {
      db.ban.mockResolvedValue(true);
    });

    it('bans permanently as manual', async () => {
      await usecase.execute({ bidderId: bidderId('bidder-1'), staffId: staffId('staff-1'), durationDays: undefined });

      expect(db.ban).toHaveBeenCalledWith({
        bidderId: 'bidder-1',
        bannedAt: NOW,
        banExpiresAt: null,
        banReason: 'manual',
      });
    });

    it('logs the ban with the staff id', async () => {
      await usecase.execute({ bidderId: bidderId('bidder-1'), staffId: staffId('staff-1'), durationDays: undefined });

      expect(log).toHaveBeenCalledWith(expect.stringContaining('staff-1'));
    });
  });

  describe('when durationDays is 7', () => {
    beforeEach(() => {
      db.ban.mockResolvedValue(true);
    });

    it('bans until seven days after now', async () => {
      await usecase.execute({ bidderId: bidderId('bidder-1'), staffId: staffId('staff-1'), durationDays: 7 });

      expect(db.ban).toHaveBeenCalledWith({
        bidderId: 'bidder-1',
        bannedAt: NOW,
        banExpiresAt: new Date(NOW.getTime() + 7 * DAY_MS),
        banReason: 'manual',
      });
    });
  });
});
