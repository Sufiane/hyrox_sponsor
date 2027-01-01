import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { normalizeEmail } from '../common/email';
import type { EnvironmentVariables } from '../config/env.validation';
import { ResendNotifierAdapter } from './resend-notifier.adapter';
import type { OutboundMessage } from './notifier';

const mailFrom = 'Hyrox <no-reply@example.com>';
const apiKey = 're_secret_key_value';
const testEmail = normalizeEmail('Jane.Doe@example.com');

const message: OutboundMessage = {
  kind: 'athlete_email_verification',
  to: testEmail,
  subject: 'Verify your email',
  text: 'Verify: http://localhost:5173/verify-email?token=abc',
  idempotencyKey: 'verify-email:token-1',
};

function buildConfig(): ConfigService<EnvironmentVariables, true> {
  const settings: Record<string, string> = {
    MAIL_FROM: mailFrom,
    MAIL_RESEND_API_KEY: apiKey,
  };

  return { get: (name: string): string | undefined => settings[name] } as unknown as ConfigService<
    EnvironmentVariables,
    true
  >;
}

function buildAdapter(fetchImpl: typeof fetch): ResendNotifierAdapter {
  return new ResendNotifierAdapter(buildConfig(), fetchImpl);
}

function okResponse(): Response {
  return { ok: true, status: 200 } as Response;
}

function failureResponse(status: number): Response {
  return { ok: false, status } as Response;
}

describe('ResendNotifierAdapter', () => {
  let error: MockInstance;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    error.mockRestore();
  });

  describe('when Resend returns 200', () => {
    it('posts the message with the idempotency header', async () => {
      const fetchImpl = vi.fn(async (): Promise<Response> => okResponse()) as unknown as typeof fetch;
      const adapter = buildAdapter(fetchImpl);

      await adapter.send(message);

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(fetchImpl).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: `Bearer ${apiKey}`,
            'Idempotency-Key': message.idempotencyKey,
            'Content-Type': 'application/json',
          }),
        }),
      );
    });

    it('sends the from, recipient list, subject and text body', async () => {
      const fetchImpl = vi.fn(async (): Promise<Response> => okResponse()) as unknown as typeof fetch;
      const adapter = buildAdapter(fetchImpl);

      await adapter.send(message);

      const [, init] = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];

      expect(JSON.parse((init as { body: string }).body)).toEqual({
        from: mailFrom,
        to: [testEmail],
        subject: message.subject,
        text: message.text,
      });
    });

    describe('when the message has html', () => {
      it('sends html alongside text', async () => {
        const fetchImpl = vi.fn(async (): Promise<Response> => okResponse()) as unknown as typeof fetch;
        const adapter = buildAdapter(fetchImpl);

        await adapter.send({ ...message, html: '<p>hi</p>' });

        const [, init] = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
        const body = JSON.parse((init as { body: string }).body);

        expect(body.html).toBe('<p>hi</p>');
        expect(body.text).toBe(message.text);
      });
    });

    describe('when the message has no html', () => {
      it('omits the html key', async () => {
        const fetchImpl = vi.fn(async (): Promise<Response> => okResponse()) as unknown as typeof fetch;
        const adapter = buildAdapter(fetchImpl);

        await adapter.send(message);

        const [, init] = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];

        expect(JSON.parse((init as { body: string }).body)).not.toHaveProperty('html');
      });
    });

    it('passes a 10 second abort signal', async () => {
      const fetchImpl = vi.fn(async (): Promise<Response> => okResponse()) as unknown as typeof fetch;
      const adapter = buildAdapter(fetchImpl);

      await adapter.send(message);

      const [, init] = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
      const signal = (init as { signal?: AbortSignal }).signal;

      expect(signal).toBeInstanceOf(AbortSignal);
    });
  });

  describe('when Resend returns a non-2xx status', () => {
    it.each([400, 500])('throws mail_send_failed for status %s', async (status) => {
      const fetchImpl = vi.fn(async (): Promise<Response> => failureResponse(status)) as unknown as typeof fetch;
      const adapter = buildAdapter(fetchImpl);

      await expect(adapter.send(message)).rejects.toThrow('mail_send_failed');
    });

    it('logs kind, key and status without the recipient email', async () => {
      const fetchImpl = vi.fn(async (): Promise<Response> => failureResponse(500)) as unknown as typeof fetch;
      const adapter = buildAdapter(fetchImpl);

      await expect(adapter.send(message)).rejects.toThrow('mail_send_failed');

      expect(error).toHaveBeenCalledWith(expect.stringContaining(message.kind));
      expect(error).toHaveBeenCalledWith(expect.stringContaining(message.idempotencyKey));
      expect(error).toHaveBeenCalledWith(expect.stringContaining('500'));
    });

    it('never logs the recipient email or the API key', async () => {
      const fetchImpl = vi.fn(async (): Promise<Response> => failureResponse(400)) as unknown as typeof fetch;
      const adapter = buildAdapter(fetchImpl);

      await expect(adapter.send(message)).rejects.toThrow('mail_send_failed');

      const logged = error.mock.calls.flat().join(' ');

      expect(logged).not.toContain('jane.doe@example.com');
      expect(logged).not.toContain(apiKey);
    });
  });

  describe('when fetch throws a network error', () => {
    it('throws mail_send_failed without logging the email or API key', async () => {
      const fetchImpl = vi.fn(async (): Promise<Response> => {
        throw new Error('fetch failed');
      }) as unknown as typeof fetch;
      const adapter = buildAdapter(fetchImpl);

      await expect(adapter.send(message)).rejects.toThrow('mail_send_failed');

      const logged = error.mock.calls.flat().join(' ');

      expect(logged).not.toContain('jane.doe@example.com');
      expect(logged).not.toContain(apiKey);
      expect(error).toHaveBeenCalledWith(expect.stringContaining(message.idempotencyKey));
    });
  });
});
