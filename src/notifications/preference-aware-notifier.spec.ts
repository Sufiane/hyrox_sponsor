import { Logger } from '@nestjs/common';
import { mock, type MockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../common/email';
import type { EmailPreferenceService } from './email-preference.service';
import type { Notifier, OutboundMessage } from './notifier';
import { PreferenceAwareNotifier } from './preference-aware-notifier';

function buildMessage(kind: OutboundMessage['kind']): OutboundMessage {
  return {
    kind,
    to: normalizeEmail('jane@example.com'),
    subject: 'Subject',
    text: 'Body',
    idempotencyKey: `key:${kind}`,
  };
}

describe('PreferenceAwareNotifier', () => {
  let inner: MockProxy<Notifier>;
  let preferences: MockProxy<EmailPreferenceService>;
  let notifier: PreferenceAwareNotifier;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    inner = mock<Notifier>();
    preferences = mock<EmailPreferenceService>();
    notifier = new PreferenceAwareNotifier(inner, preferences);
  });

  describe('when the kind is optional and the email opted out', () => {
    it('does not send', async () => {
      preferences.isOptedOut.mockResolvedValue(true);

      await notifier.send(buildMessage('payout_setup_nudge'));

      expect(preferences.isOptedOut).toHaveBeenCalledWith(expect.any(String), 'REMINDERS');
      expect(inner.send).not.toHaveBeenCalled();
    });
  });

  describe('when the kind is optional and the email did not opt out', () => {
    it('sends', async () => {
      preferences.isOptedOut.mockResolvedValue(false);
      const message = buildMessage('payout_setup_nudge');

      await notifier.send(message);

      expect(inner.send).toHaveBeenCalledWith(message);
    });
  });

  describe('when the kind is mandatory', () => {
    it('sends without querying preferences', async () => {
      const message = buildMessage('athlete_password_reset');

      await notifier.send(message);

      expect(preferences.isOptedOut).not.toHaveBeenCalled();
      expect(inner.send).toHaveBeenCalledWith(message);
    });
  });

  describe('when the lookup throws', () => {
    it('sends anyway', async () => {
      preferences.isOptedOut.mockRejectedValue(new Error('db down'));
      const message = buildMessage('payout_setup_reminder');

      await notifier.send(message);

      expect(inner.send).toHaveBeenCalledWith(message);
    });
  });
});
