import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import { payoutSetupReminderMessage, type BlockedPayoutsContext } from './blocked-payouts-messages';

function context(overrides: Partial<BlockedPayoutsContext> = {}): BlockedPayoutsContext {
  return {
    raceEntryId: raceEntryId('entry-1'),
    raceName: 'Hyrox London',
    athleteName: 'Alex Runner',
    athleteEmail: normalizeEmail('alex@example.com'),
    webBaseUrl: 'http://localhost:5173',
    waitingCount: 2,
    daysWaiting: 7,
    trigger: { kind: 'cadence', slot: 2 },
    ...overrides,
  };
}

describe('payoutSetupReminderMessage', () => {
  describe('always', () => {
    it('addresses the athlete with the reminder kind and subject', () => {
      const message = payoutSetupReminderMessage(context());

      expect(message.kind).toBe('payout_setup_reminder');
      expect(message.to).toBe('alex@example.com');
      expect(message.subject).toBe('Set up payouts to receive your sponsorship payout for Hyrox London');
    });

    it('links to payout setup and carries the reference', () => {
      const message = payoutSetupReminderMessage(context());

      expect(message.text).toContain('http://localhost:5173/account/payouts');
      expect(message.text).toContain('Reference: entry-1');
    });

    it('promises nothing about money or deadlines', () => {
      const message = payoutSetupReminderMessage(context());

      expect(message.text).not.toContain('$');
      expect(message.text.toLowerCase()).not.toContain('refund');
    });
  });

  describe('when the slot is 1', () => {
    it('keys the message by slot and omits the last-reminder line', () => {
      const message = payoutSetupReminderMessage(context({ trigger: { kind: 'cadence', slot: 1 } }));

      expect(message.idempotencyKey).toBe('entry-1:payout_setup_reminder:1');
      expect(message.text).not.toContain('last automatic reminder');
    });
  });

  describe('when the slot is 3', () => {
    it('adds the last-reminder line', () => {
      const message = payoutSetupReminderMessage(context({ trigger: { kind: 'cadence', slot: 3 } }));

      expect(message.idempotencyKey).toBe('entry-1:payout_setup_reminder:3');
      expect(message.text).toContain('This is the last automatic reminder.');
    });
  });

  describe('when sent by staff', () => {
    const nudgedAt = new Date('2026-12-22T10:00:00Z');

    it('keys the message by the nudge time and omits the last-reminder line', () => {
      const message = payoutSetupReminderMessage(context({ trigger: { kind: 'staff', nudgedAt } }));

      expect(message.idempotencyKey).toBe(`entry-1:payout_setup_reminder:staff:${nudgedAt.getTime()}`);
      expect(message.text).not.toContain('last automatic reminder');
    });

    it('keeps the kind, link and no amounts', () => {
      const message = payoutSetupReminderMessage(context({ trigger: { kind: 'staff', nudgedAt } }));

      expect(message.kind).toBe('payout_setup_reminder');
      expect(message.text).toContain('http://localhost:5173/account/payouts');
      expect(message.text).not.toContain('$');
    });
  });

  describe('when one sponsorship is waiting', () => {
    it('uses the singular', () => {
      const message = payoutSetupReminderMessage(context({ waitingCount: 1 }));

      expect(message.text).toContain('1 approved sponsorship for Hyrox London is waiting for payout');
    });
  });

  describe('when several sponsorships are waiting', () => {
    it('uses the plural', () => {
      const message = payoutSetupReminderMessage(context({ waitingCount: 3 }));

      expect(message.text).toContain('3 approved sponsorships for Hyrox London are waiting for payout');
    });
  });
});
