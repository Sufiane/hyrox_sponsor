import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import { normalizeEmail } from '../../../common/email';
import { athleteId, raceEntryId, staffId } from '../../../common/ids';
import { cents } from '../../../common/money';
import type { BlockedPayoutsNotifier } from '../notify-blocked-payouts/blocked-payouts-notifier';
import {
  BLOCKED_LIST_LIMIT,
  StaffBlockedPayoutsUsecase,
  STAFF_NUDGE_COOLDOWN_MILLIS,
} from './staff-blocked-payouts.usecase';
import type { StaffBlockedPayoutsUsecaseDb, StaffBlockedRow } from './staff-blocked-payouts.usecase.db';

const DAY = 86_400_000;
const now = new Date('2026-12-22T12:00:00Z');
const staff = staffId('staff-2');
const entryId = raceEntryId('entry-1');

function row(
  overrides: Partial<StaffBlockedRow> = {},
  athlete: Partial<StaffBlockedRow['athlete']> = {},
): StaffBlockedRow {
  return {
    raceEntryId: entryId,
    raceName: 'Hyrox London',
    athlete: {
      id: athleteId('athlete-1'),
      name: 'Alex Runner',
      email: normalizeEmail('alex@example.com'),
      emailVerified: true,
      isBanned: false,
      stripeConnectAccountId: null,
      stripeConnectDetailsSubmitted: false,
      stripeConnectPayoutsEnabled: false,
      ...athlete,
    },
    remindersSent: 1,
    approvedAt: [new Date(now.getTime() - 10 * DAY)],
    amountAtRiskCents: cents(15_000),
    lastNudgedAt: null,
    lastNudgedBy: null,
    ...overrides,
  };
}

describe('StaffBlockedPayoutsUsecase', () => {
  let db: DeepMockProxy<StaffBlockedPayoutsUsecaseDb>;
  let notifier: DeepMockProxy<BlockedPayoutsNotifier>;
  let warn: ReturnType<typeof vi.spyOn>;
  let usecase: StaffBlockedPayoutsUsecase;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<StaffBlockedPayoutsUsecaseDb>();
    notifier = mockDeep<BlockedPayoutsNotifier>();
    usecase = new StaffBlockedPayoutsUsecase(db, notifier);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('list', () => {
    describe('when there are no blocked entries', () => {
      it('returns an empty list', async () => {
        db.listBlocked.mockResolvedValue([]);

        await expect(usecase.list(now)).resolves.toEqual({ items: [], total: 0 });
      });
    });

    describe('when entries have different ages', () => {
      it('sorts the oldest approval first and computes the waiting time', async () => {
        const newer = row({ raceEntryId: raceEntryId('newer'), approvedAt: [new Date(now.getTime() - 2 * DAY)] });
        const older = row({
          raceEntryId: raceEntryId('older'),
          approvedAt: [new Date(now.getTime() - 40 * DAY), new Date(now.getTime() - 5 * DAY)],
        });
        db.listBlocked.mockResolvedValue([newer, older]);

        const { items } = await usecase.list(now);

        expect(items.map((item) => item.raceEntryId)).toEqual(['older', 'newer']);
        expect(items[0].daysWaiting).toBe(40);
        expect(items[0].waitingCount).toBe(2);
        expect(items[1].daysWaiting).toBe(2);
      });
    });

    describe('when there are more entries than the cap', () => {
      it('keeps the longest-waiting entries and reports the full total', async () => {
        const rows = Array.from({ length: BLOCKED_LIST_LIMIT + 1 }, (_, index) =>
          row({
            raceEntryId: raceEntryId(`entry-${index}`),
            approvedAt: [new Date(now.getTime() - (index + 1) * DAY)],
          }),
        );
        db.listBlocked.mockResolvedValue(rows);

        const { items, total } = await usecase.list(now);

        expect(total).toBe(BLOCKED_LIST_LIMIT + 1);
        expect(items).toHaveLength(BLOCKED_LIST_LIMIT);
        expect(items[0].raceEntryId).toBe(`entry-${BLOCKED_LIST_LIMIT}`);
        expect(items.map((item) => item.raceEntryId)).not.toContain('entry-0');
      });
    });

    describe('when reminders are exhausted', () => {
      it('flags the entry', async () => {
        db.listBlocked.mockResolvedValue([row({ remindersSent: 3 }), row({ remindersSent: 2 })]);

        const { items } = await usecase.list(now);

        expect(items.map((item) => item.remindersExhausted)).toEqual([true, false]);
      });
    });

    describe('when the athlete is banned or unverified', () => {
      it('cannot be nudged', async () => {
        db.listBlocked.mockResolvedValue([row({}, { isBanned: true }), row({}, { emailVerified: false }), row()]);

        const { items } = await usecase.list(now);

        expect(items.map((item) => item.canNudge)).toEqual([false, false, true]);
      });
    });

    describe('when the connect status differs', () => {
      it('maps each status', async () => {
        db.listBlocked.mockResolvedValue([
          row({}, {}),
          row({}, { stripeConnectAccountId: 'acct_1' as never }),
          row({}, { stripeConnectAccountId: 'acct_2' as never, stripeConnectDetailsSubmitted: true }),
        ]);

        const { items } = await usecase.list(now);

        expect(items.map((item) => item.connectStatus)).toEqual(['NOT_STARTED', 'INCOMPLETE', 'RESTRICTED']);
      });
    });

    describe('when an entry was nudged before', () => {
      it('exposes the last nudge', async () => {
        const nudgedAt = new Date(now.getTime() - DAY);
        db.listBlocked.mockResolvedValue([row({ lastNudgedAt: nudgedAt, lastNudgedBy: staffId('staff-1') })]);

        const { items } = await usecase.list(now);

        expect(items[0].lastStaffNudgeAt).toEqual(nudgedAt);
        expect(items[0].lastStaffNudgeBy).toBe('staff-1');
      });
    });

    describe('when an entry has won bids at risk', () => {
      it('exposes the gross amount in cents', async () => {
        db.listBlocked.mockResolvedValue([row({ amountAtRiskCents: cents(42_500) })]);

        const { items } = await usecase.list(now);

        expect(items[0].amountAtRiskCents).toBe(42_500);
      });
    });

    describe('when an entry is listed', () => {
      it('exposes the athlete identity only', async () => {
        db.listBlocked.mockResolvedValue([row()]);

        const { items } = await usecase.list(now);

        expect(items[0].athlete).toEqual({ id: 'athlete-1', name: 'Alex Runner', email: 'alex@example.com' });
      });
    });
  });

  describe('nudge', () => {
    beforeEach(() => {
      db.findBlocked.mockResolvedValue(row());
      db.claimNudge.mockResolvedValue(true);
      db.revertNudge.mockResolvedValue(undefined);
      notifier.notifyStaffNudge.mockResolvedValue(true);
    });

    describe('when the entry is not blocked', () => {
      it('throws blocked_payout_not_found', async () => {
        db.findBlocked.mockResolvedValue(null);

        await expect(usecase.nudge(entryId, staff, now)).rejects.toThrow(new NotFoundError('blocked_payout_not_found'));
        expect(notifier.notifyStaffNudge).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is banned', () => {
      it('throws athlete_banned', async () => {
        db.findBlocked.mockResolvedValue(row({}, { isBanned: true }));

        await expect(usecase.nudge(entryId, staff, now)).rejects.toThrow(new ConflictError('athlete_banned'));
        expect(db.claimNudge).not.toHaveBeenCalled();
      });
    });

    describe('when the email is unverified', () => {
      it('throws athlete_email_unverified', async () => {
        db.findBlocked.mockResolvedValue(row({}, { emailVerified: false }));

        await expect(usecase.nudge(entryId, staff, now)).rejects.toThrow(new ConflictError('athlete_email_unverified'));
        expect(db.claimNudge).not.toHaveBeenCalled();
      });
    });

    describe('when the last nudge was under 24 h ago', () => {
      it('throws nudge_too_soon', async () => {
        db.findBlocked.mockResolvedValue(
          row({ lastNudgedAt: new Date(now.getTime() - STAFF_NUDGE_COOLDOWN_MILLIS + 1) }),
        );

        await expect(usecase.nudge(entryId, staff, now)).rejects.toThrow(new ConflictError('nudge_too_soon'));
        expect(db.claimNudge).not.toHaveBeenCalled();
      });
    });

    describe('when the last nudge was exactly 24 h ago', () => {
      it('allows the nudge', async () => {
        db.findBlocked.mockResolvedValue(row({ lastNudgedAt: new Date(now.getTime() - STAFF_NUDGE_COOLDOWN_MILLIS) }));

        await expect(usecase.nudge(entryId, staff, now)).resolves.toBeUndefined();
      });
    });

    describe('when the claim is lost', () => {
      it('throws nudge_too_soon without sending', async () => {
        db.claimNudge.mockResolvedValue(false);

        await expect(usecase.nudge(entryId, staff, now)).rejects.toThrow(new ConflictError('nudge_too_soon'));
        expect(notifier.notifyStaffNudge).not.toHaveBeenCalled();
      });
    });

    describe('when the email is delivered', () => {
      it('claims, sends, audit-logs and does not revert', async () => {
        const previous = new Date(now.getTime() - 3 * DAY);
        db.findBlocked.mockResolvedValue(row({ lastNudgedAt: previous }));

        await usecase.nudge(entryId, staff, now);

        expect(db.claimNudge).toHaveBeenCalledWith(entryId, previous, now, staff);
        expect(notifier.notifyStaffNudge).toHaveBeenCalledWith(
          expect.objectContaining({ raceEntryId: entryId, waitingCount: 1 }),
          10,
          now,
        );
        expect(warn).toHaveBeenCalledWith('payout_staff_action action=nudge race_entry=entry-1 staff=staff-2');
        expect(db.revertNudge).not.toHaveBeenCalled();
      });
    });

    describe('when delivery fails', () => {
      it('reverts the claim to the previous values and throws nudge_delivery_failed', async () => {
        const previous = new Date(now.getTime() - 3 * DAY);
        db.findBlocked.mockResolvedValue(row({ lastNudgedAt: previous, lastNudgedBy: staffId('staff-1') }));
        notifier.notifyStaffNudge.mockResolvedValue(false);

        await expect(usecase.nudge(entryId, staff, now)).rejects.toThrow(new ConflictError('nudge_delivery_failed'));
        expect(db.revertNudge).toHaveBeenCalledWith(entryId, now, { at: previous, by: staffId('staff-1') });
      });
    });
  });
});
