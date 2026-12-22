import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NormalizedEmail } from '../../../common/email';
import type { RaceEntryId } from '../../../common/ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { auctionsHeldForPayoutsMessage } from './held-auctions-messages';

export type HeldTarget = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athlete: { name: string; email: NormalizedEmail };
};

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class HeldAuctionsNotifier {
  private readonly logger = new Logger(HeldAuctionsNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notifyHeld(target: HeldTarget): Promise<boolean> {
    try {
      await this.notifier.send(
        auctionsHeldForPayoutsMessage({
          raceEntryId: target.raceEntryId,
          raceName: target.raceName,
          athleteName: target.athlete.name,
          athleteEmail: target.athlete.email,
          webBaseUrl: this.config.get('WEB_BASE_URL', { infer: true }),
        }),
      );

      return true;
    } catch (error) {
      this.logger.warn(`Race entry ${target.raceEntryId} hold notification skipped: ${errorClass(error)}`);

      return false;
    }
  }
}
