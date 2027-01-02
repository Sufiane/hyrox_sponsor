import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { EnvironmentVariables } from '../config/env.validation';
import { ErrorReporter } from '../observability/error-reporter';
import { AuctionService } from './auction.service';

const HOURLY_AT_MINUTE_17 = '17 * * * *';

@Injectable()
export class PaymentReconciliationTask {
  private readonly logger = new Logger(PaymentReconciliationTask.name);
  private running = false;

  constructor(
    private readonly auctions: AuctionService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly errorReporter: ErrorReporter,
  ) {}

  @Cron(HOURLY_AT_MINUTE_17)
  async run(): Promise<void> {
    if (!this.config.get('PAYMENT_RECONCILIATION_ENABLED', { infer: true }) || this.running) {
      return;
    }

    this.running = true;

    try {
      const totals = await this.auctions.runPaymentReconciliation(new Date());

      this.logger.log(
        `Payment reconciliation: scanned=${totals.scanned} canceled=${totals.canceled} released=${totals.released} voided=${totals.voided} flagged=${totals.flagged} failed=${totals.failed}`,
      );
    } catch (error) {
      this.errorReporter.capture(error);
      this.logger.error(`Payment reconciliation failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
