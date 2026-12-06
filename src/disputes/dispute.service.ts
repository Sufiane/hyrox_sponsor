import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, NotFoundError } from '../common/domain-error';
import type { AuctionId, DisputeId } from '../common/ids';
import { DisputeDb, type AwaitingArbitrationRecord, type DisputeDetail } from './dispute.db';
import { RaiseDisputeUsecase } from './usecases/raise-dispute/raise-dispute.usecase';
import type { RaiseDisputeInput, RaiseDisputeResult } from './usecases/raise-dispute/raise-dispute-input';
import type { ResolveDisputeInput } from './usecases/resolve-dispute/resolve-dispute-input';
import { ResolveDisputeUsecase } from './usecases/resolve-dispute/resolve-dispute.usecase';

export type RaiseDisputeResponse = RaiseDisputeResult;
export type AwaitingArbitrationList = { items: AwaitingArbitrationRecord[]; pendingTotal: number };

export const AWAITING_ARBITRATION_LIMIT = 50;

@Injectable()
export class DisputeService {
  private readonly logger = new Logger(DisputeService.name);

  constructor(
    private readonly db: DisputeDb,
    private readonly raiseUsecase: RaiseDisputeUsecase,
    private readonly resolveUsecase: ResolveDisputeUsecase,
  ) {}

  async hasOpenDispute(auctionId: AuctionId): Promise<boolean> {
    const dispute = await this.db.findOpenForAuction(auctionId);

    return dispute !== null;
  }

  async raise(input: RaiseDisputeInput): Promise<RaiseDisputeResult> {
    return this.raiseUsecase.execute(input);
  }

  async resolve(input: ResolveDisputeInput): Promise<void> {
    return this.resolveUsecase.execute(input);
  }

  async listAwaitingArbitration(): Promise<AwaitingArbitrationList> {
    const [items, pendingTotal] = await Promise.all([
      this.db.listAwaitingArbitration(AWAITING_ARBITRATION_LIMIT),
      this.db.countAwaitingArbitration(),
    ]);

    return { items, pendingTotal };
  }

  async getDetail(disputeId: DisputeId): Promise<DisputeDetail> {
    const detail = await this.db.findDetail(disputeId);

    if (detail === null) {
      this.logger.warn(`Dispute ${disputeId} not found`);

      throw new NotFoundError('dispute_not_found');
    }

    return detail;
  }

  async claim(disputeId: DisputeId): Promise<void> {
    const claimed = await this.db.claim(disputeId);

    if (claimed) {
      this.logger.log(`Dispute ${disputeId} claimed for arbitration`);

      return;
    }

    const detail = await this.db.findDetail(disputeId);

    if (detail === null) {
      this.logger.warn(`Dispute ${disputeId} not found on claim`);

      throw new NotFoundError('dispute_not_found');
    }

    if (detail.dispute.status === 'ARBITRATION') {
      this.logger.log(`Dispute ${disputeId} already claimed for arbitration`);

      return;
    }

    this.logger.warn(`Dispute ${disputeId} with status ${detail.dispute.status} is not claimable`);

    throw new ConflictError('dispute_already_resolved');
  }
}
