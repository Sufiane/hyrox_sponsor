import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import { BATCH_SIZE } from '../../process-in-batches';
import type { HeldAuctionsNotifier, HeldTarget } from './held-auctions-notifier';
import { NotifyHeldAuctionsUsecase } from './notify-held-auctions.usecase';
import type { NotifyHeldAuctionsUsecaseDb } from './notify-held-auctions.usecase.db';

const now = new Date('2026-12-22T06:00:00Z');

function target(id: string): HeldTarget {
  return {
    raceEntryId: raceEntryId(id),
    raceName: 'Hyrox London',
    athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
  };
}

describe('NotifyHeldAuctionsUsecase', () => {
  let db: DeepMockProxy<NotifyHeldAuctionsUsecaseDb>;
  let notifier: DeepMockProxy<HeldAuctionsNotifier>;
  let usecase: NotifyHeldAuctionsUsecase;
  let error: MockInstance;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    db = mockDeep<NotifyHeldAuctionsUsecaseDb>();
    notifier = mockDeep<HeldAuctionsNotifier>();
    notifier.notifyHeld.mockResolvedValue(true);
    usecase = new NotifyHeldAuctionsUsecase(db, notifier);
  });

  afterEach(() => {
    error.mockRestore();
  });

  describe('when no entry is held', () => {
    beforeEach(() => {
      db.findHeld.mockResolvedValue([]);
    });

    it('notifies nobody and returns zero', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(db.claim).not.toHaveBeenCalled();
    });
  });

  describe('when a held entry is claimed', () => {
    beforeEach(() => {
      db.findHeld.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(true);
    });

    it('sends the notification once and counts it', async () => {
      await expect(usecase.execute(now)).resolves.toBe(1);

      expect(db.claim).toHaveBeenCalledWith('entry-1', now);
      expect(notifier.notifyHeld).toHaveBeenCalledTimes(1);
      expect(notifier.notifyHeld).toHaveBeenCalledWith(target('entry-1'));
    });

    it('claims before it sends', async () => {
      await usecase.execute(now);

      expect(db.claim.mock.invocationCallOrder[0]).toBeLessThan(notifier.notifyHeld.mock.invocationCallOrder[0]);
    });
  });

  describe('when the send fails after the claim', () => {
    beforeEach(() => {
      db.findHeld.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(true);
      notifier.notifyHeld.mockResolvedValue(false);
    });

    it('does not count it', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);
    });
  });

  describe('when the claim is lost to another tick', () => {
    beforeEach(() => {
      db.findHeld.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(false);
    });

    it('does not send and returns zero', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(notifier.notifyHeld).not.toHaveBeenCalled();
    });
  });

  describe('when the claim throws for one entry', () => {
    beforeEach(() => {
      db.findHeld.mockResolvedValue([target('entry-1'), target('entry-2')]);
      db.claim.mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce(true);
    });

    it('still processes the next entry', async () => {
      await expect(usecase.execute(now)).resolves.toBe(1);

      expect(notifier.notifyHeld).toHaveBeenCalledTimes(1);
      expect(notifier.notifyHeld).toHaveBeenCalledWith(target('entry-2'));
    });

    it('logs the deferred entry', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith('Race entry entry-1 hold notification deferred: db down');
    });
  });

  describe('when results span two pages', () => {
    beforeEach(() => {
      const firstPage = Array.from({ length: BATCH_SIZE }, (_, index) => target(`entry-${index}`));

      db.findHeld.mockResolvedValueOnce(firstPage).mockResolvedValueOnce([target('entry-last')]);
      db.claim.mockResolvedValue(true);
    });

    it('pages after the last entry and counts all', async () => {
      await expect(usecase.execute(now)).resolves.toBe(BATCH_SIZE + 1);

      expect(db.findHeld).toHaveBeenNthCalledWith(1, now, null, BATCH_SIZE);
      expect(db.findHeld).toHaveBeenNthCalledWith(2, now, `entry-${BATCH_SIZE - 1}`, BATCH_SIZE);
    });
  });
});
