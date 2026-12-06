import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { EnvironmentVariables } from '../config/env.validation';
import { LoggingNotifierAdapter } from './logging-notifier.adapter';
import { NotificationsModule } from './notifications.module';
import { Notifier } from './notifier';
import { ResendNotifierAdapter } from './resend-notifier.adapter';

function buildConfig(provider: string): ConfigService<EnvironmentVariables, true> {
  return {
    get: (name: string): string | undefined => (name === 'MAIL_PROVIDER' ? provider : undefined),
  } as unknown as ConfigService<EnvironmentVariables, true>;
}

let configValue: ConfigService<EnvironmentVariables, true> = buildConfig('log');

@Global()
@Module({
  providers: [{ provide: ConfigService, useFactory: (): ConfigService<EnvironmentVariables, true> => configValue }],
  exports: [ConfigService],
})
class MockConfigModule {}

async function resolveNotifier(provider: string): Promise<Notifier> {
  configValue = buildConfig(provider);

  const moduleRef = await Test.createTestingModule({
    imports: [MockConfigModule, NotificationsModule],
  }).compile();

  return moduleRef.get(Notifier);
}

describe('NotificationsModule', () => {
  describe('when MAIL_PROVIDER is log', () => {
    it('provides the logging adapter', async () => {
      const notifier = await resolveNotifier('log');

      expect(notifier).toBeInstanceOf(LoggingNotifierAdapter);
    });
  });

  describe('when MAIL_PROVIDER is resend', () => {
    it('provides the Resend adapter', async () => {
      const notifier = await resolveNotifier('resend');

      expect(notifier).toBeInstanceOf(ResendNotifierAdapter);
    });
  });
});
