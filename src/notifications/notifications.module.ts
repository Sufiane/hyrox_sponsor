import { Module } from '@nestjs/common';
import { LoggingNotifierAdapter } from './logging-notifier.adapter';
import { Notifier } from './notifier';

@Module({
  providers: [{ provide: Notifier, useClass: LoggingNotifierAdapter }],
  exports: [Notifier],
})
export class NotificationsModule {}
