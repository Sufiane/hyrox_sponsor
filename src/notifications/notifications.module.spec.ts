import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { normalizeEmail } from '../common/email';
import type { EnvironmentVariables } from '../config/env.validation';
import { LoggingNotifierAdapter } from './logging-notifier.adapter';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsModule } from './notifications.module';
import { Notifier, type OutboundMessage } from './notifier';
import { PreferenceAwareNotifier } from './preference-aware-notifier';
import { ResendNotifierAdapter } from './resend-notifier.adapter';

function buildConfig(provider: string): ConfigService<EnvironmentVariables, true> {
  return {
    get: (name: string): string | undefined => (name === 'MAIL_PROVIDER' ? provider : undefined),
  } as unknown as ConfigService<EnvironmentVariables, true>;
}

let configValue: ConfigService<EnvironmentVariables, true> = buildConfig('log');

@Global()
@Module({
  providers: [
    { provide: ConfigService, useFactory: (): ConfigService<EnvironmentVariables, true> => configValue },
    { provide: PrismaService, useValue: {} },
  ],
  exports: [ConfigService, PrismaService],
})
class MockConfigModule {}

async function resolveNotifier(provider: string): Promise<Notifier> {
  configValue = buildConfig(provider);

  const moduleRef = await Test.createTestingModule({
    imports: [MockConfigModule, NotificationsModule],
  }).compile();

  return moduleRef.get(Notifier);
}

const mandatoryMessage: OutboundMessage = {
  kind: 'athlete_password_reset',
  to: normalizeEmail('jane@example.com'),
  subject: 'Subject',
  text: 'Body',
  idempotencyKey: 'key',
};

describe('NotificationsModule', () => {
  describe('when MAIL_PROVIDER is log', () => {
    it('wraps the logging adapter', async () => {
      const sendSpy = vi.spyOn(LoggingNotifierAdapter.prototype, 'send');
      const notifier = await resolveNotifier('log');

      await notifier.send(mandatoryMessage);

      expect(notifier).toBeInstanceOf(PreferenceAwareNotifier);
      expect(sendSpy).toHaveBeenCalledWith(mandatoryMessage);
    });
  });

  describe('when MAIL_PROVIDER is resend', () => {
    it('wraps the Resend adapter', async () => {
      const sendSpy = vi.spyOn(ResendNotifierAdapter.prototype, 'send').mockResolvedValue(undefined);
      const notifier = await resolveNotifier('resend');

      await notifier.send(mandatoryMessage);

      expect(notifier).toBeInstanceOf(PreferenceAwareNotifier);
      expect(sendSpy).toHaveBeenCalledWith(mandatoryMessage);
    });
  });
});
