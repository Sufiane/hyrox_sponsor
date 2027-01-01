import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import type { EnvironmentVariables } from '../config/env.validation';
import { ErrorReporter } from '../observability/error-reporter';
import { JobHealthService } from './job-health.service';

const CHECK_INTERVAL_MILLIS = 300_000;

@Injectable()
export class JobHealthTask {
  private readonly logger = new Logger(JobHealthTask.name);
  private running = false;

  constructor(
    private readonly health: JobHealthService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly errorReporter: ErrorReporter,
  ) {}

  @Interval(CHECK_INTERVAL_MILLIS)
  async tick(): Promise<void> {
    if (!this.config.get('JOB_MONITOR_ENABLED', { infer: true }) || this.running) {
      return;
    }

    this.running = true;

    try {
      await this.health.check(new Date());
    } catch (error) {
      this.errorReporter.capture(error);
      this.logger.error(`job_health_probe_failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
