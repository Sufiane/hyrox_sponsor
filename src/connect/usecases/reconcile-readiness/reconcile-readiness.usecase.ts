import { Injectable, Logger } from '@nestjs/common';
import { ConnectService } from '../../connect.service';
import { ReconcileReadinessUsecaseDb, type ReadinessCandidate } from './reconcile-readiness.usecase.db';

const PAGE_SIZE = 50;
const MAX_PER_RUN = 200;

export type ReadinessSweepTotals = { scanned: number; synced: number; failed: number };

@Injectable()
export class ReconcileReadinessUsecase {
  private readonly logger = new Logger(ReconcileReadinessUsecase.name);

  constructor(
    private readonly db: ReconcileReadinessUsecaseDb,
    private readonly connect: ConnectService,
  ) {}

  async execute(now: Date): Promise<ReadinessSweepTotals> {
    const totals: ReadinessSweepTotals = { scanned: 0, synced: 0, failed: 0 };
    let after: ReadinessCandidate['athleteId'] | null = null;

    while (totals.scanned < MAX_PER_RUN) {
      const limit = Math.min(PAGE_SIZE, MAX_PER_RUN - totals.scanned);
      const page = await this.db.findStale(now, limit, after);

      for (const candidate of page) {
        await this.syncOne(candidate, totals);
      }

      const last = page.at(-1);

      if (last === undefined || page.length < limit) {
        break;
      }

      after = last.athleteId;
    }

    if (totals.scanned > 0) {
      this.logger.log(
        `connect_readiness_sweep scanned=${totals.scanned} synced=${totals.synced} failed=${totals.failed}`,
      );
    }

    return totals;
  }

  private async syncOne(candidate: ReadinessCandidate, totals: ReadinessSweepTotals): Promise<void> {
    totals.scanned += 1;

    try {
      await this.connect.syncReadiness(candidate.accountId);
      totals.synced += 1;
    } catch (error) {
      totals.failed += 1;
      this.logger.warn(
        `connect_readiness_sweep_failed athlete=${candidate.athleteId} account=${candidate.accountId} reason=${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
