import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';
import { AlertRouterService } from './alert-router.service';
import { AlertSink } from './alert-sink';
import { NoopAlertSink } from './noop-alert-sink.adapter';
import { WebhookAlertSink } from './webhook-alert-sink.adapter';

@Module({
  providers: [
    {
      provide: AlertSink,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>): AlertSink => {
        const url = config.get('ALERT_WEBHOOK_URL', { infer: true });

        if (url == null) {
          return new NoopAlertSink();
        }

        return new WebhookAlertSink(url, config.get('ALERT_WEBHOOK_TIMEOUT_MILLIS', { infer: true }));
      },
    },
    AlertRouterService,
  ],
  exports: [AlertRouterService],
})
export class AlertingModule {}
