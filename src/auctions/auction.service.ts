import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuctionId } from '../common/ids';
import { AuctionDb } from './auction.db';
import { CloseAuctionsUsecase, type CloseTotals } from './usecases/close-auctions/close-auctions.usecase';
import { MaterializeAuctionsUsecase } from './usecases/materialize-auctions/materialize-auctions.usecase';
import { OpenAuctionsUsecase } from './usecases/open-auctions/open-auctions.usecase';
import {
  ResolvePaymentActionsUsecase,
  type ResolveTotals,
} from './usecases/resolve-payment-actions/resolve-payment-actions.usecase';
import { SettleAuctionsUsecase, type SettleTotals } from './usecases/settle-auctions/settle-auctions.usecase';

export type LifecycleTickResult = {
  materialized: number;
  opened: number;
  closedWithWinner: number;
  closedNoSale: number;
  paid: number;
  paymentFailed: number;
  handedOver: number;
  settlementDeferred: number;
  recovered: number;
  actionExpired: number;
  recoveryDeferred: number;
};

const NO_CLOSES: CloseTotals = { won: 0, noSale: 0 };
const NO_SETTLEMENTS: SettleTotals = { paid: 0, paymentFailed: 0, handedOver: 0, deferred: 0 };
const NO_RESOLUTIONS: ResolveTotals = { recovered: 0, expired: 0, handedOver: 0, deferred: 0 };

type AuctionRecord = NonNullable<Awaited<ReturnType<AuctionDb['findById']>>>;

@Injectable()
export class AuctionService {
  private readonly logger = new Logger(AuctionService.name);

  constructor(
    private readonly db: AuctionDb,
    private readonly materializeAuctions: MaterializeAuctionsUsecase,
    private readonly openAuctions: OpenAuctionsUsecase,
    private readonly closeAuctions: CloseAuctionsUsecase,
    private readonly settleAuctions: SettleAuctionsUsecase,
    private readonly resolvePaymentActions: ResolvePaymentActionsUsecase,
  ) {}

  async getById(id: AuctionId): Promise<AuctionRecord> {
    const auction = await this.db.findById(id);

    if (!auction) {
      this.logger.warn(`Auction ${id} not found`);

      throw new NotFoundException('auction_not_found');
    }

    return auction;
  }

  async runLifecycleTick(now: Date): Promise<LifecycleTickResult> {
    const [creation, ending, resolution] = await Promise.all([
      this.materializeThenOpen(now),
      this.closeThenSettle(now),
      this.guarded('resolve', () => this.resolvePaymentActions.execute(now), NO_RESOLUTIONS),
    ]);

    return {
      materialized: creation.materialized,
      opened: creation.opened,
      closedWithWinner: ending.closed.won,
      closedNoSale: ending.closed.noSale,
      paid: ending.settled.paid,
      paymentFailed: ending.settled.paymentFailed,
      handedOver: ending.settled.handedOver + resolution.handedOver,
      settlementDeferred: ending.settled.deferred,
      recovered: resolution.recovered,
      actionExpired: resolution.expired,
      recoveryDeferred: resolution.deferred,
    };
  }

  private async closeThenSettle(now: Date): Promise<{ closed: CloseTotals; settled: SettleTotals }> {
    const closed = await this.guarded('close', () => this.closeAuctions.execute(now), NO_CLOSES);
    const settled = await this.guarded('settle', () => this.settleAuctions.execute(now), NO_SETTLEMENTS);

    return { closed, settled };
  }

  private async materializeThenOpen(now: Date): Promise<{ materialized: number; opened: number }> {
    const materialized = await this.guarded('materialize', () => this.materializeAuctions.execute(now), 0);
    const opened = await this.guarded('open', () => this.openAuctions.execute(now), 0);

    return { materialized, opened };
  }

  private async guarded<Result>(phase: string, run: () => Promise<Result>, fallback: Result): Promise<Result> {
    try {
      return await run();
    } catch (error) {
      this.logger.error(`Auction ${phase} phase failed: ${error instanceof Error ? error.message : String(error)}`);

      return fallback;
    }
  }
}
