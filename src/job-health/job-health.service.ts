import { Injectable, Logger } from '@nestjs/common';
import { JobHealthDb } from './job-health.db';
import { SIGNAL_CODES, evaluateSignals, type Finding } from './job-health.signals';

function describeFinding(finding: Finding): string {
  return `job_alert code=${finding.code} count=${finding.count} oldest_age_min=${finding.oldestAgeMinutes} auctions=${finding.auctionIds.join(',')}`;
}

@Injectable()
export class JobHealthService {
  private readonly logger = new Logger(JobHealthService.name);

  constructor(private readonly db: JobHealthDb) {}

  async check(now: Date): Promise<number> {
    const probes = await this.db.probeAll(now);
    const findings = evaluateSignals(probes, now);

    for (const finding of findings) {
      if (finding.severity === 'error') {
        this.logger.error(describeFinding(finding));
      } else {
        this.logger.warn(describeFinding(finding));
      }
    }

    this.logger.log(`job_health alerts=${findings.length} signals=${SIGNAL_CODES.length}`);

    return findings.length;
  }
}
