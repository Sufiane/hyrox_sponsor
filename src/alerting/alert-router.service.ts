import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';
import { AlertSink, type AlertCandidate, type AlertMessage, type AlertSeverity } from './alert-sink';

const MINUTE_MILLIS = 60_000;

@Injectable()
export class AlertRouterService {
  private readonly logger = new Logger(AlertRouterService.name);
  private readonly active = new Map<string, number>();

  constructor(
    private readonly sink: AlertSink,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async reconcile(candidates: readonly AlertCandidate[], now: Date): Promise<void> {
    const present = new Set<string>();

    for (const candidate of candidates) {
      if (!this.meetsMinimum(candidate.severity)) {
        continue;
      }

      present.add(candidate.code);

      if (!(await this.raiseOne(candidate, now))) {
        return;
      }
    }

    for (const code of [...this.active.keys()]) {
      if (present.has(code)) {
        continue;
      }

      if (!(await this.deliver({ kind: 'recovered', severity: 'warn', code, text: `${code} recovered` }))) {
        return;
      }

      this.active.delete(code);
    }
  }

  async raise(candidate: AlertCandidate, now: Date): Promise<void> {
    if (this.meetsMinimum(candidate.severity)) {
      await this.raiseOne(candidate, now);
    }
  }

  async notify(candidate: AlertCandidate): Promise<void> {
    await this.deliver({ kind: 'firing', ...candidate });
  }

  private async raiseOne(candidate: AlertCandidate, now: Date): Promise<boolean> {
    const lastSentAt = this.active.get(candidate.code);
    const cooldownMillis = this.config.get('ALERT_COOLDOWN_MINUTES', { infer: true }) * MINUTE_MILLIS;

    if (lastSentAt !== undefined && now.getTime() - lastSentAt < cooldownMillis) {
      return true;
    }

    const delivered = await this.deliver({ kind: lastSentAt === undefined ? 'firing' : 'reminder', ...candidate });

    if (delivered) {
      this.active.set(candidate.code, now.getTime());
    }

    return delivered;
  }

  private meetsMinimum(severity: AlertSeverity): boolean {
    return severity === 'error' || this.config.get('ALERT_MIN_SEVERITY', { infer: true }) === 'warn';
  }

  private async deliver(alert: AlertMessage): Promise<boolean> {
    try {
      await this.sink.send(alert);

      return true;
    } catch (error) {
      this.logger.warn(
        `alert_send_failed code=${alert.code} kind=${alert.kind} ${error instanceof Error ? error.message : String(error)}`,
      );

      return false;
    }
  }
}
