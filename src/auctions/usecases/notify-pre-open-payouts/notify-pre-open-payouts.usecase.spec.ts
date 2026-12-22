import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import { BATCH_SIZE } from '../../process-in-batches';
import type { PreOpenPayoutsNotifier, PreOpenTarget } from './pre-open-payouts-notifier';
import { NotifyPreOpenPayoutsUsecase } from './notify-pre-open-payouts.usecase';
import type { NotifyPreOpenPayoutsUsecaseDb } from './notify-pre-open-payouts.usecase.db';

const now = new Date('2026-12-22T06:00:00Z');

function target(id: string): PreOpenTarget {
  return {
    raceEntryId: raceEntryId(id),
    raceName: 'Hyrox London',
    athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
    opensAt: new Date('2026-12-24T00:00:00Z'),
  };
}

describe('NotifyPreOpenPayoutsUsecase', () => {
  let db: DeepMockProxy<NotifyPreOpenPayoutsUsecaseDb>;
  let notifier: DeepMockProxy<PreOpenPayoutsNotifier>;
  let usecase: NotifyPreOpenPayoutsUsecase;
  let error: MockInstance;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    db = mockDeep<NotifyPreOpenPayoutsUsecaseDb>();
    notifier = mockDeep<PreOpenPayoutsNotifier>();
    notifier.notifyPreOpen.mockResolvedValue(true);
    usecase = new NotifyPreOpenPayoutsUsecase(db, notifier);
  });

  afterEach(() => {
    error.mockRestore();
  });

  describe('when no entry is due', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([]);
    });

    it('notifies nobody and returns zero', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(db.claim).not.toHaveBeenCalled();
    });
  });

  describe('when a due entry is claimed', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(true);
    });

    it('sends the notification once and counts it', async () => {
      await expect(usecase.execute(now)).resolves.toBe(1);

      expect(db.claim).toHaveBeenCalledWith('entry-1', now);
      expect(notifier.notifyPreOpen).toHaveBeenCalledTimes(1);
      expect(notifier.notifyPreOpen).toHaveBeenCalledWith(target('entry-1'), now);
    });

    it('claims before it sends', async () => {
      await usecase.execute(now);

      expect(db.claim.mock.invocationCallOrder[0]).toBeLessThan(notifier.notifyPreOpen.mock.invocationCallOrder[0]);
    });
  });

  describe('when the send fails after the claim', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(true);
      notifier.notifyPreOpen.mockResolvedValue(false);
    });

    it('does not count it', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);
    });
  });

  describe('when the claim is lost to another tick', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(false);
    });

    it('does not send and returns zero', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(notifier.notifyPreOpen).not.toHaveBeenCalled();
    });
  });

  describe('when the claim throws for one entry', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1'), target('entry-2')]);
      db.claim.mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce(true);
    });

    it('still processes the next entry', async () => {
      await expect(usecase.execute(now)).resolves.toBe(1);

      expect(notifier.notifyPreOpen).toHaveBeenCalledTimes(1);
      expect(notifier.notifyPreOpen).toHaveBeenCalledWith(target('entry-2'), now);
    });

    it('logs the deferred entry', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith('Race entry entry-1 pre-open nudge deferred: db down');
    });
  });

  describe('when results span two pages', () => {
    beforeEach(() => {
      const firstPage = Array.from({ length: BATCH_SIZE }, (_, index) => target(`entry-${index}`));

      db.findDue.mockResolvedValueOnce(firstPage).mockResolvedValueOnce([target('entry-last')]);
      db.claim.mockResolvedValue(true);
    });

    it('pages after the last entry and counts all', async () => {
      await expect(usecase.execute(now)).resolves.toBe(BATCH_SIZE + 1);

      expect(db.findDue).toHaveBeenNthCalledWith(1, now, null, BATCH_SIZE);
      expect(db.findDue).toHaveBeenNthCalledWith(2, now, `entry-${BATCH_SIZE - 1}`, BATCH_SIZE);
    });
  });

  describe('when fetching a later page throws', () => {
    beforeEach(() => {
      const firstPage = Array.from({ length: BATCH_SIZE }, (_, index) => target(`entry-${index}`));

      db.findDue.mockResolvedValueOnce(firstPage).mockRejectedValueOnce(new Error('db down'));
      db.claim.mockResolvedValue(true);
    });

    it('keeps the count from earlier pages', async () => {
      await expect(usecase.execute(now)).resolves.toBe(BATCH_SIZE);
    });

    it('logs the failure', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith('Pre-open nudge sweep stopped early: db down');
    });
  });
});
