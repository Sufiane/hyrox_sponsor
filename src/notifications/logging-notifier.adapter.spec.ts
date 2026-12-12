import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { normalizeEmail } from '../common/email';
import { LoggingNotifierAdapter, maskEmail } from './logging-notifier.adapter';
import type { OutboundMessage } from './notifier';

const message: OutboundMessage = {
  kind: 'settlement_paid_bidder',
  to: normalizeEmail('Jane.Doe@example.com'),
  subject: 'Payment received',
  text: 'Body text',
  idempotencyKey: 'auction-1:settlement_paid_bidder',
};

describe('maskEmail', () => {
  it('keeps the first character and the domain', () => {
    expect(maskEmail('jane.doe@example.com')).toBe('j***@example.com');
  });
});

describe('LoggingNotifierAdapter', () => {
  let log: MockInstance;
  let debug: MockInstance;
  let adapter: LoggingNotifierAdapter;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    debug = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    adapter = new LoggingNotifierAdapter();
  });

  afterEach(() => {
    log.mockRestore();
    debug.mockRestore();
  });

  describe('when a message is sent', () => {
    it('logs kind, masked recipient and key at log level', async () => {
      await adapter.send(message);

      expect(log).toHaveBeenCalledWith(
        'Notification settlement_paid_bidder to j***@example.com key auction-1:settlement_paid_bidder',
      );
    });

    it('logs subject and body at debug level only', async () => {
      await adapter.send(message);

      expect(debug).toHaveBeenCalledWith(expect.stringContaining('Body text'));
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Body text'));
    });

    it('never logs the full address', async () => {
      await adapter.send(message);

      const logged = [...log.mock.calls, ...debug.mock.calls].flat().join(' ');

      expect(logged).not.toContain('jane.doe@example.com');
    });
  });

  describe('when the body carries a payment link', () => {
    const linkMessage: OutboundMessage = {
      ...message,
      kind: 'settlement_action_required_bidder',
      text: 'Confirm here: https://app.example.com/pay/eyJhbGciOi.payload.sig-_x today',
    };

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    describe('and NODE_ENV is production', () => {
      it('redacts the token in every log line', async () => {
        vi.stubEnv('NODE_ENV', 'production');

        await adapter.send(linkMessage);

        const logged = [...log.mock.calls, ...debug.mock.calls].flat().join(' ');

        expect(logged).toContain('https://app.example.com/pay/*** today');
        expect(logged).not.toContain('eyJhbGciOi');
      });
    });

    describe('and NODE_ENV is not production', () => {
      it('keeps the link', async () => {
        vi.stubEnv('NODE_ENV', 'development');

        await adapter.send(linkMessage);

        expect(debug).toHaveBeenCalledWith(expect.stringContaining('/pay/eyJhbGciOi.payload.sig-_x'));
      });
    });
  });

  describe('when the body carries a bidder recovery link', () => {
    const recoveryMessage: OutboundMessage = {
      ...message,
      kind: 'bidder_recovery_link',
      text: 'Sign in: https://x/bidder/recover?token=abc_DEF-123\nignore otherwise',
    };

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    describe('and NODE_ENV is production', () => {
      it('redacts the token in every log line', async () => {
        vi.stubEnv('NODE_ENV', 'production');

        await adapter.send(recoveryMessage);

        const logged = [...log.mock.calls, ...debug.mock.calls].flat().join(' ');

        expect(logged).toContain('/bidder/recover?token=***');
        expect(logged).not.toContain('abc_DEF-123');
      });
    });

    describe('and NODE_ENV is not production', () => {
      it('keeps the link', async () => {
        vi.stubEnv('NODE_ENV', 'development');

        await adapter.send(recoveryMessage);

        expect(debug).toHaveBeenCalledWith(expect.stringContaining('/bidder/recover?token=abc_DEF-123'));
      });
    });
  });
});
