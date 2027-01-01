import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import { bidderStrikeId, staffId } from '../../../common/ids';
import type { ReverseBidderStrikeInput } from './reverse-bidder-strike-input';
import { ReverseBidderStrikeUsecase } from './reverse-bidder-strike.usecase';
import { ReverseBidderStrikeUsecaseDb } from './reverse-bidder-strike.usecase.db';

const input: ReverseBidderStrikeInput = { strikeId: bidderStrikeId('strike-1'), staffId: staffId('staff-1') };

describe('ReverseBidderStrikeUsecase', () => {
  let db: DeepMockProxy<ReverseBidderStrikeUsecaseDb>;
  let usecase: ReverseBidderStrikeUsecase;
  let warn: MockInstance;
  let log: MockInstance;

  beforeEach(async () => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    db = mockDeep<ReverseBidderStrikeUsecaseDb>();
    const moduleRef = await Test.createTestingModule({
      providers: [ReverseBidderStrikeUsecase, { provide: ReverseBidderStrikeUsecaseDb, useValue: db }],
    }).compile();
    usecase = moduleRef.get(ReverseBidderStrikeUsecase);
    log.mockClear();
  });

  afterEach(() => {
    warn.mockRestore();
    log.mockRestore();
  });

  describe('when the strike does not exist', () => {
    beforeEach(() => {
      db.reverse.mockResolvedValue({ status: 'not_found' });
    });

    it('throws bidder_strike_not_found', async () => {
      await expect(usecase.execute(input)).rejects.toThrow(NotFoundError);
      await expect(usecase.execute(input)).rejects.toThrow('bidder_strike_not_found');
    });

    it('logs a warning with the id', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('strike-1'));
    });
  });

  describe('when the strike is already reversed', () => {
    beforeEach(() => {
      db.reverse.mockResolvedValue({ status: 'already_reversed' });
    });

    it('throws bidder_strike_already_reversed', async () => {
      await expect(usecase.execute(input)).rejects.toThrow(ConflictError);
      await expect(usecase.execute(input)).rejects.toThrow('bidder_strike_already_reversed');
    });

    it('logs a warning with the id', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('strike-1'));
    });
  });

  describe('when the reversal succeeds', () => {
    beforeEach(() => {
      db.reverse.mockResolvedValue({ status: 'reversed', activeCount: 1, unbanned: false });
    });

    it('passes the strike id, staff id and a timestamp to the db', async () => {
      await usecase.execute(input);

      expect(db.reverse).toHaveBeenCalledWith({
        strikeId: input.strikeId,
        staffId: input.staffId,
        at: expect.any(Date),
      });
    });

    it('resolves undefined', async () => {
      await expect(usecase.execute(input)).resolves.toBeUndefined();
    });

    describe('when the ban was lifted', () => {
      beforeEach(() => {
        db.reverse.mockResolvedValue({ status: 'reversed', activeCount: 2, unbanned: true });
      });

      it('logs the lifted ban', async () => {
        await usecase.execute(input);

        expect(log).toHaveBeenCalledWith(expect.stringContaining('strike-1'));
      });
    });

    describe('when no ban was lifted', () => {
      it('logs nothing', async () => {
        await usecase.execute(input);

        expect(log).not.toHaveBeenCalled();
      });
    });
  });
});
