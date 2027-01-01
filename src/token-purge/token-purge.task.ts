import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { EnvironmentVariables } from '../config/env.validation';
import { ErrorReporter } from '../observability/error-reporter';
import { TokenPurgeService } from './token-purge.service';

const DAILY_AT_0323 = '23 3 * * *';

@Injectable()
export class TokenPurgeTask {
  private readonly logger = new Logger(TokenPurgeTask.name);
  private running = false;

  constructor(
    private readonly purge: TokenPurgeService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly errorReporter: ErrorReporter,
  ) {}

  @Cron(DAILY_AT_0323)
  async run(): Promise<void> {
    if (!this.config.get('TOKEN_PURGE_ENABLED', { infer: true }) || this.running) {
      return;
    }

    this.running = true;

    try {
      await this.purge.execute(new Date());
    } catch (error) {
      this.errorReporter.capture(error);
      this.logger.error(`refresh_token_purge_error ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
