import { Injectable, Logger } from '@nestjs/common';
import { Notifier, type OutboundMessage } from './notifier';

export function maskEmail(email: string): string {
  const atIndex = email.lastIndexOf('@');

  return `${email.slice(0, 1)}***${email.slice(atIndex)}`;
}

@Injectable()
export class LoggingNotifierAdapter extends Notifier {
  private readonly logger = new Logger(LoggingNotifierAdapter.name);

  send(message: OutboundMessage): Promise<void> {
    this.logger.log(`Notification ${message.kind} to ${maskEmail(message.to)} key ${message.idempotencyKey}`);
    this.logger.debug(`Notification ${message.idempotencyKey} subject: ${message.subject}\n${message.text}`);

    return Promise.resolve();
  }
}
