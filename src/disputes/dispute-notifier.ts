import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';
import { Notifier, type OutboundMessage } from '../notifications/notifier';
import {
  disputeRaisedMessages,
  disputeResolvedMessages,
  type DisputeDecision,
  type DisputeMessageContext,
  type DisputeResolvedContext,
} from './dispute-messages';
import { errorClass } from './error-class';

export type DisputeRaisedInput = Omit<DisputeMessageContext, 'webBaseUrl'>;

export type DisputeResolvedInput = Omit<DisputeResolvedContext, 'webBaseUrl'>;

@Injectable()
export class DisputeNotifier {
  private readonly logger = new Logger(DisputeNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async raised(input: DisputeRaisedInput): Promise<void> {
    await this.sendAll(input, () => disputeRaisedMessages({ ...input, webBaseUrl: this.webBaseUrl() }));
  }

  async resolved(input: DisputeResolvedInput, decision: DisputeDecision): Promise<void> {
    await this.sendAll(input, () => disputeResolvedMessages({ ...input, webBaseUrl: this.webBaseUrl() }, decision));
  }

  private webBaseUrl(): string {
    return this.config.get('WEB_BASE_URL', { infer: true });
  }

  private async sendAll(input: DisputeRaisedInput, build: () => OutboundMessage[]): Promise<void> {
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
