import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { EnvironmentVariables } from '../config/env.validation';
import { ErrorReporter } from '../observability/error-reporter';
import { ReconcileReadinessUsecase } from './usecases/reconcile-readiness/reconcile-readiness.usecase';

const HOURLY_AT_MINUTE_41 = '41 * * * *';

@Injectable()
export class ConnectReadinessTask {
  private readonly logger = new Logger(ConnectReadinessTask.name);
  private running = false;

  constructor(
    private readonly sweep: ReconcileReadinessUsecase,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly errorReporter: ErrorReporter,
  ) {}

  @Cron(HOURLY_AT_MINUTE_41)
  async run(): Promise<void> {
    if (!this.config.get('PAYMENT_RECONCILIATION_ENABLED', { infer: true }) || this.running) {
      return;
    }

    this.running = true;

    try {
      await this.sweep.execute(new Date());
    } catch (error) {
      this.errorReporter.capture(error);
      this.logger.error(`connect_readiness_sweep_error ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
