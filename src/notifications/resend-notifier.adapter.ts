import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';
import { Notifier, type OutboundMessage } from './notifier';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const REQUEST_TIMEOUT_MILLISECONDS = 10_000;

export const RESEND_FETCH = 'RESEND_FETCH';

@Injectable()
export class ResendNotifierAdapter extends Notifier {
  private readonly logger = new Logger(ResendNotifierAdapter.name);
  private readonly mailFrom: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    @Optional() @Inject(RESEND_FETCH) fetchImpl?: typeof fetch,
  ) {
    super();

    this.mailFrom = config.get('MAIL_FROM', { infer: true }) ?? '';
    this.apiKey = config.get('MAIL_RESEND_API_KEY', { infer: true }) ?? '';
    this.fetchImpl = fetchImpl ?? fetch;
  }

  async send(message: OutboundMessage): Promise<void> {
    let status: number | undefined;

    try {
      const response = await this.fetchImpl(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Idempotency-Key': message.idempotencyKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.mailFrom,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html == null ? {} : { html: message.html }),
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
      });

      status = response.status;

      if (!response.ok) {
        this.logger.error(
          `Resend send failed kind ${message.kind} key ${message.idempotencyKey} status ${response.status}`,
        );

        throw new Error('mail_send_failed');
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'mail_send_failed') {
        throw error;
      }

      const statusLabel = status == null ? 'unknown' : String(status);

      this.logger.error(`Resend send failed kind ${message.kind} key ${message.idempotencyKey} status ${statusLabel}`);

      throw new Error('mail_send_failed');
    }
  }
}
