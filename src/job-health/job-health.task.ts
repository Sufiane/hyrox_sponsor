import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { AlertRouterService } from '../alerting/alert-router.service';
import type { EnvironmentVariables } from '../config/env.validation';
import { JobHealthService } from './job-health.service';

const CHECK_INTERVAL_MILLIS = 300_000;

@Injectable()
export class JobHealthTask {
  private readonly logger = new Logger(JobHealthTask.name);
  private running = false;

  constructor(
    private readonly health: JobHealthService,
    private readonly router: AlertRouterService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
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
      this.logger.error(`job_health_probe_failed: ${error instanceof Error ? error.message : String(error)}`);
      await this.router.raise(
        {
          code: 'job_health_probe_failed',
          severity: 'error',
          text: 'job_health_probe_failed: job monitor could not run its probes',
        },
        new Date(),
      );
    } finally {
      this.running = false;
    }
  }
}
