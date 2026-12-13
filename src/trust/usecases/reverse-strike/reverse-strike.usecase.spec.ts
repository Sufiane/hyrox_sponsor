import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import { staffId, strikeId } from '../../../common/ids';
import type { ReverseStrikeInput } from './reverse-strike-input';
import { ReverseStrikeUsecase } from './reverse-strike.usecase';
import { ReverseStrikeUsecaseDb } from './reverse-strike.usecase.db';

const input: ReverseStrikeInput = { strikeId: strikeId('strike-1'), staffId: staffId('staff-1') };

describe('ReverseStrikeUsecase', () => {
  let db: DeepMockProxy<ReverseStrikeUsecaseDb>;
  let usecase: ReverseStrikeUsecase;
  let warn: MockInstance;
  let log: MockInstance;

  beforeEach(async () => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    db = mockDeep<ReverseStrikeUsecaseDb>();
    const moduleRef = await Test.createTestingModule({
      providers: [ReverseStrikeUsecase, { provide: ReverseStrikeUsecaseDb, useValue: db }],
    }).compile();
    usecase = moduleRef.get(ReverseStrikeUsecase);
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

    it('throws strike_not_found', async () => {
      await expect(usecase.execute(input)).rejects.toThrow(NotFoundError);
      await expect(usecase.execute(input)).rejects.toThrow('strike_not_found');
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

    it('throws strike_already_reversed', async () => {
      await expect(usecase.execute(input)).rejects.toThrow(ConflictError);
      await expect(usecase.execute(input)).rejects.toThrow('strike_already_reversed');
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
