import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AlertingModule } from './alerting.module';
import { AlertSink } from './alert-sink';
import { NoopAlertSink } from './noop-alert-sink.adapter';
import { WebhookAlertSink } from './webhook-alert-sink.adapter';

async function sinkFor(values: Record<string, unknown>): Promise<AlertSink> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [(): Record<string, unknown> => values] }),
      AlertingModule,
    ],
  }).compile();

  return moduleRef.get(AlertSink);
}

describe('AlertingModule sink selection', () => {
  describe('when ALERT_WEBHOOK_URL is unset', () => {
    it('uses the noop sink', async () => {
      expect(await sinkFor({})).toBeInstanceOf(NoopAlertSink);
    });
  });

  describe('when ALERT_WEBHOOK_URL is set', () => {
    it('uses the webhook sink', async () => {
      const sink = await sinkFor({
        ALERT_WEBHOOK_URL: 'https://hooks.example.com/x',
        ALERT_WEBHOOK_TIMEOUT_MILLIS: 5_000,
      });

      expect(sink).toBeInstanceOf(WebhookAlertSink);
    });
  });
});
