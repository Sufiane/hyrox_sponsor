import { Logger } from '@nestjs/common';
import type { NormalizedEmail } from '../common/email';
import type { EmailPreferenceService } from './email-preference.service';
import { maskEmail } from './logging-notifier.adapter';
import { categoryOf, type NotificationCategory } from './notification-category';
import { Notifier, type OutboundMessage } from './notifier';

export class PreferenceAwareNotifier extends Notifier {
  private readonly logger = new Logger(PreferenceAwareNotifier.name);

  constructor(
    private readonly inner: Notifier,
    private readonly preferences: EmailPreferenceService,
  ) {
    super();
  }

  async send(message: OutboundMessage): Promise<void> {
    const category = categoryOf(message.kind);

    if (category !== null && (await this.optedOut(message.to, category))) {
      this.logger.log(`Notification ${message.kind} suppressed key ${message.idempotencyKey}`);

      return;
    }

    await this.inner.send(message);
  }

  private async optedOut(email: NormalizedEmail, category: NotificationCategory): Promise<boolean> {
    try {
      return await this.preferences.isOptedOut(email, category);
    } catch (error) {
      this.logger.warn(
        `Opt-out lookup failed for ${maskEmail(email)} (${error instanceof Error ? error.name : 'unknown'}); sending anyway`,
      );

      return false;
    }
  }
}
