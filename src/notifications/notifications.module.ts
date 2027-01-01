import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';
import { EmailOptOutDb } from './email-opt-out.db';
import { EmailPreferenceService } from './email-preference.service';
import { LoggingNotifierAdapter } from './logging-notifier.adapter';
import { Notifier } from './notifier';
import { PreferenceAwareNotifier } from './preference-aware-notifier';
import { ResendNotifierAdapter } from './resend-notifier.adapter';

@Module({
  providers: [
    LoggingNotifierAdapter,
    ResendNotifierAdapter,
    EmailOptOutDb,
    EmailPreferenceService,
    {
      provide: Notifier,
      inject: [ConfigService, ResendNotifierAdapter, LoggingNotifierAdapter, EmailPreferenceService],
      useFactory: (
        config: ConfigService<EnvironmentVariables, true>,
        resend: ResendNotifierAdapter,
        logging: LoggingNotifierAdapter,
        preferences: EmailPreferenceService,
      ): Notifier =>
        new PreferenceAwareNotifier(
          config.get('MAIL_PROVIDER', { infer: true }) === 'resend' ? resend : logging,
          preferences,
        ),
    },
  ],
  exports: [Notifier, EmailPreferenceService],
})
export class NotificationsModule {}
