import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { HealthDb } from './health.db';

const READINESS_TIMEOUT_MILLIS = 2_000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly db: HealthDb) {}

  async ready(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;

    try {
      await Promise.race([
        this.db.ping(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), READINESS_TIMEOUT_MILLIS);
        }),
      ]);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown';

      this.logger.warn(`readiness_db_ping_failed: ${reason}`);

      throw new ServiceUnavailableException('db_unavailable');
    } finally {
      clearTimeout(timer);
    }
  }
}
