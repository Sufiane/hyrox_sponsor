import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NormalizedEmail } from '../../../common/email';
import type { RaceEntryId } from '../../../common/ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { MILLIS_PER_DAY } from '../../auction-window';
import { payoutSetupNudgeMessage } from './pre-open-payouts-messages';

export type PreOpenTarget = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athlete: { name: string; email: NormalizedEmail };
  opensAt: Date;
};

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

function daysUntil(opensAt: Date, now: Date): number {
  return Math.max(1, Math.ceil((opensAt.getTime() - now.getTime()) / MILLIS_PER_DAY));
}

@Injectable()
export class PreOpenPayoutsNotifier {
  private readonly logger = new Logger(PreOpenPayoutsNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notifyPreOpen(target: PreOpenTarget, now: Date): Promise<boolean> {
    try {
      await this.notifier.send(
        payoutSetupNudgeMessage({
          raceEntryId: target.raceEntryId,
          raceName: target.raceName,
          athleteName: target.athlete.name,
          athleteEmail: target.athlete.email,
          webBaseUrl: this.config.get('WEB_BASE_URL', { infer: true }),
          daysUntilOpen: daysUntil(target.opensAt, now),
        }),
      );

      return true;
    } catch (error) {
      this.logger.warn(`Race entry ${target.raceEntryId} pre-open nudge skipped: ${errorClass(error)}`);

      return false;
    }
  }
}
