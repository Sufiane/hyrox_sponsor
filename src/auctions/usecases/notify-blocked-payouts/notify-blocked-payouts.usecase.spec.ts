import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import { BATCH_SIZE } from '../../process-in-batches';
import type { BlockedPayoutsNotifier, BlockedTarget } from './blocked-payouts-notifier';
import { NotifyBlockedPayoutsUsecase } from './notify-blocked-payouts.usecase';
import type { NotifyBlockedPayoutsUsecaseDb } from './notify-blocked-payouts.usecase.db';

const DAY = 86_400_000;
const now = new Date('2026-12-22T06:00:00Z');

function target(id: string, overrides: Partial<BlockedTarget> = {}): BlockedTarget {
  return {
    raceEntryId: raceEntryId(id),
    raceName: 'Hyrox London',
    athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
    sent: 0,
    approvedAt: [new Date(now.getTime() - 8 * DAY)],
    waitingCount: 1,
    ...overrides,
  };
}

describe('NotifyBlockedPayoutsUsecase', () => {
  let db: DeepMockProxy<NotifyBlockedPayoutsUsecaseDb>;
  let notifier: DeepMockProxy<BlockedPayoutsNotifier>;
  let usecase: NotifyBlockedPayoutsUsecase;
  let error: MockInstance;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    db = mockDeep<NotifyBlockedPayoutsUsecaseDb>();
    notifier = mockDeep<BlockedPayoutsNotifier>();
    notifier.notifyBlocked.mockResolvedValue(true);
    usecase = new NotifyBlockedPayoutsUsecase(db, notifier);
  });

  afterEach(() => {
    error.mockRestore();
  });

  describe('when no entry is due', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([]);
    });

    it('sends nothing and returns zero', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(db.claim).not.toHaveBeenCalled();
    });
  });

  describe('when the target is not due by the clock', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1', { sent: 2, approvedAt: [new Date(now.getTime() - 8 * DAY)] })]);
    });

    it('does not claim', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(db.claim).not.toHaveBeenCalled();
    });
  });

  describe('when the approval dates are empty', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1', { approvedAt: [] })]);
    });

    it('skips the target', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(db.claim).not.toHaveBeenCalled();
    });
  });

  describe('when a due target is claimed', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(true);
    });

    it('claims the elapsed slot and sends with the days waiting', async () => {
      await expect(usecase.execute(now)).resolves.toBe(1);

      expect(db.claim).toHaveBeenCalledWith('entry-1', 0, 2);
      expect(notifier.notifyBlocked).toHaveBeenCalledWith(target('entry-1'), 2, 8);
    });

    it('claims before it sends', async () => {
      await usecase.execute(now);

      expect(db.claim.mock.invocationCallOrder[0]).toBeLessThan(notifier.notifyBlocked.mock.invocationCallOrder[0]);
    });
  });

  describe('when the claim is lost to another tick', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(false);
    });

    it('does not send', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(notifier.notifyBlocked).not.toHaveBeenCalled();
    });
  });

  describe('when the send fails after the claim', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1')]);
      db.claim.mockResolvedValue(true);
      notifier.notifyBlocked.mockResolvedValue(false);
    });

    it('does not count it', async () => {
      await expect(usecase.execute(now)).resolves.toBe(0);

      expect(db.claim).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the claim throws for one target', () => {
    beforeEach(() => {
      db.findDue.mockResolvedValue([target('entry-1'), target('entry-2')]);
      db.claim.mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce(true);
    });

    it('still processes the next target', async () => {
      await expect(usecase.execute(now)).resolves.toBe(1);

      expect(notifier.notifyBlocked).toHaveBeenCalledTimes(1);
    });

    it('logs the deferred entry', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith('Race entry entry-1 payout reminder deferred: db down');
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

      expect(db.findDue).toHaveBeenNthCalledWith(2, now, `entry-${BATCH_SIZE - 1}`, BATCH_SIZE);
    });
  });
});
