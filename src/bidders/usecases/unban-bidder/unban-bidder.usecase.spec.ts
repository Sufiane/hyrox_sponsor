import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import { bidderId, staffId } from '../../../common/ids';
import { UnbanBidderUsecase } from './unban-bidder.usecase';
import { UnbanBidderUsecaseDb } from './unban-bidder.usecase.db';

const NOW = new Date('2027-01-01T12:00:00Z');
const input = { bidderId: bidderId('bidder-1'), staffId: staffId('staff-1') };

describe('UnbanBidderUsecase', () => {
  let db: DeepMockProxy<UnbanBidderUsecaseDb>;
  let usecase: UnbanBidderUsecase;
  let warn: MockInstance;
  let log: MockInstance;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    db = mockDeep<UnbanBidderUsecaseDb>();
    const moduleRef = await Test.createTestingModule({
      providers: [UnbanBidderUsecase, { provide: UnbanBidderUsecaseDb, useValue: db }],
    }).compile();
    usecase = moduleRef.get(UnbanBidderUsecase);
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
    log.mockRestore();
  });

  describe('when the bidder does not exist', () => {
    beforeEach(() => {
      db.unban.mockResolvedValue({ status: 'not_found' });
    });

    it('throws bidder_not_found', async () => {
      await expect(usecase.execute(input)).rejects.toThrow(NotFoundError);
      await expect(usecase.execute(input)).rejects.toThrow('bidder_not_found');
    });

    it('logs a warning with the id', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('bidder-1'));
    });
  });

  describe('when the bidder has no active ban', () => {
    beforeEach(() => {
      db.unban.mockResolvedValue({ status: 'not_banned' });
    });

    it('throws bidder_not_banned', async () => {
      await expect(usecase.execute(input)).rejects.toThrow(ConflictError);
      await expect(usecase.execute(input)).rejects.toThrow('bidder_not_banned');
    });
  });

  describe('when the bidder is banned', () => {
    beforeEach(() => {
      db.unban.mockResolvedValue({ status: 'unbanned' });
    });

    it('asks the db to unban at the current time', async () => {
      await usecase.execute(input);

      expect(db.unban).toHaveBeenCalledWith({ bidderId: 'bidder-1', at: NOW });
    });

    it('logs the unban with the staff id', async () => {
      await usecase.execute(input);

      expect(log).toHaveBeenCalledWith(expect.stringContaining('staff-1'));
    });
  });
});
