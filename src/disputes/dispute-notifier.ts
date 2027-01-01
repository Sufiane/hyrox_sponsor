import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';
import { Notifier, type OutboundMessage } from '../notifications/notifier';
import {
  disputeRaisedMessages,
  disputeResolvedMessages,
  type DisputeDecision,
  type DisputeMessageContext,
} from './dispute-messages';

export type DisputeNotifyInput = Omit<DisputeMessageContext, 'webBaseUrl'>;

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class DisputeNotifier {
  private readonly logger = new Logger(DisputeNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async raised(input: DisputeNotifyInput): Promise<void> {
    await this.sendAll(input, () => disputeRaisedMessages(this.withBaseUrl(input)));
  }

  async resolved(input: DisputeNotifyInput, decision: DisputeDecision): Promise<void> {
    await this.sendAll(input, () => disputeResolvedMessages(this.withBaseUrl(input), decision));
  }

  private withBaseUrl(input: DisputeNotifyInput): DisputeMessageContext {
    return { ...input, webBaseUrl: this.config.get('WEB_BASE_URL', { infer: true }) };
  }

  private async sendAll(input: DisputeNotifyInput, build: () => OutboundMessage[]): Promise<void> {
    let messages: OutboundMessage[];

    try {
      messages = build();
    } catch (error) {
      this.logger.warn(`Dispute ${input.disputeId} notification skipped: ${errorClass(error)}`);

      return;
    }

    for (const message of messages) {
      try {
        await this.notifier.send(message);
      } catch (error) {
        this.logger.warn(`Dispute ${input.disputeId} ${message.kind} notification skipped: ${errorClass(error)}`);
      }
    }
  }
}
