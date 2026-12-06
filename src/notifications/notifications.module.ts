import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';
import { LoggingNotifierAdapter } from './logging-notifier.adapter';
import { Notifier } from './notifier';
import { ResendNotifierAdapter } from './resend-notifier.adapter';

@Module({
  providers: [
    LoggingNotifierAdapter,
    ResendNotifierAdapter,
    {
      provide: Notifier,
      inject: [ConfigService, ResendNotifierAdapter, LoggingNotifierAdapter],
      useFactory: (
        config: ConfigService<EnvironmentVariables, true>,
        resend: ResendNotifierAdapter,
        logging: LoggingNotifierAdapter,
      ): Notifier => (config.get('MAIL_PROVIDER', { infer: true }) === 'resend' ? resend : logging),
    },
  ],
  exports: [Notifier],
})
export class NotificationsModule {}
