import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuctionId } from '../common/ids';
import type { StripePaymentIntentId } from '../common/stripe-ids';
import { AuctionDb } from './auction.db';
import { CloseAuctionsUsecase, type CloseTotals } from './usecases/close-auctions/close-auctions.usecase';
import { ExpireProofsUsecase, type ExpiryTotals } from './usecases/expire-proofs/expire-proofs.usecase';
import { MaterializeAuctionsUsecase } from './usecases/materialize-auctions/materialize-auctions.usecase';
import {
  OpenPaymentRecoveryUsecase,
  type PaymentRecoverySession,
} from './usecases/open-payment-recovery/open-payment-recovery.usecase';
import { NotifyBlockedPayoutsUsecase } from './usecases/notify-blocked-payouts/notify-blocked-payouts.usecase';
import { NotifyHeldAuctionsUsecase } from './usecases/notify-held-auctions/notify-held-auctions.usecase';
import { NotifyPreOpenPayoutsUsecase } from './usecases/notify-pre-open-payouts/notify-pre-open-payouts.usecase';
import { OpenAuctionsUsecase } from './usecases/open-auctions/open-auctions.usecase';
import { PayoutAuctionsUsecase, type PayoutTotals } from './usecases/payout-auctions/payout-auctions.usecase';
import type { ReconciliationResult } from './usecases/reconcile-payments/reconcile-intent';
import {
  ReconcilePaymentsUsecase,
  type ReconcileTotals,
} from './usecases/reconcile-payments/reconcile-payments.usecase';
import {
  ResolvePaymentActionsUsecase,
  type ResolveTotals,
} from './usecases/resolve-payment-actions/resolve-payment-actions.usecase';
import { SettleAuctionsUsecase, type SettleTotals } from './usecases/settle-auctions/settle-auctions.usecase';

export type LifecycleTickResult = {
  materialized: number;
  opened: number;
  preOpenNudged: number;
  heldNotified: number;
  closedWithWinner: number;
  closedNoSale: number;
  paid: number;
  paymentFailed: number;
  handedOver: number;
  settlementDeferred: number;
  actionRequired: number;
  recovered: number;
  actionExpired: number;
  recoveryDeferred: number;
  paidOut: number;
  payoutDeferred: number;
  remindersSent: number;
  forfeited: number;
  expiryDeferred: number;
  payoutRemindersSent: number;
};

const NO_CLOSES: CloseTotals = { won: 0, noSale: 0 };
const NO_SETTLEMENTS: SettleTotals = { paid: 0, paymentFailed: 0, handedOver: 0, deferred: 0, actionRequired: 0 };
const NO_RESOLUTIONS: ResolveTotals = { recovered: 0, expired: 0, handedOver: 0, deferred: 0 };
const NO_PAYOUTS: PayoutTotals = { paidOut: 0, deferred: 0 };
const NO_EXPIRY: ExpiryTotals = { remindersSent: 0, forfeited: 0, deferred: 0 };

type AuctionRecord = NonNullable<Awaited<ReturnType<AuctionDb['findById']>>>;

@Injectable()
export class AuctionService {
  private readonly logger = new Logger(AuctionService.name);

  constructor(
    private readonly db: AuctionDb,
    private readonly materializeAuctions: MaterializeAuctionsUsecase,
    private readonly openAuctions: OpenAuctionsUsecase,
    private readonly notifyPreOpenPayouts: NotifyPreOpenPayoutsUsecase,
    private readonly notifyHeldAuctions: NotifyHeldAuctionsUsecase,
    private readonly notifyBlockedPayouts: NotifyBlockedPayoutsUsecase,
    private readonly closeAuctions: CloseAuctionsUsecase,
    private readonly settleAuctions: SettleAuctionsUsecase,
    private readonly resolvePaymentActions: ResolvePaymentActionsUsecase,
    private readonly payoutAuctions: PayoutAuctionsUsecase,
    private readonly expireProofs: ExpireProofsUsecase,
    private readonly reconcilePayments: ReconcilePaymentsUsecase,
    private readonly openRecovery: OpenPaymentRecoveryUsecase,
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
    const [creation, ending, resolution, payouts, expiry] = await Promise.all([
      this.materializeThenOpen(now),
      this.closeThenSettle(now),
      this.guarded('resolve', () => this.resolvePaymentActions.execute(now), NO_RESOLUTIONS),
      this.guarded('payout', () => this.payoutAuctions.execute(now), NO_PAYOUTS),
      this.guarded('expiry', () => this.expireProofs.execute(now), NO_EXPIRY),
    ]);

    const payoutRemindersSent = await this.guarded(
      'notify_blocked_payouts',
      () => this.notifyBlockedPayouts.execute(now),
      0,
    );

    return {
      materialized: creation.materialized,
      opened: creation.opened,
      preOpenNudged: creation.preOpenNudged,
      heldNotified: creation.heldNotified,
      closedWithWinner: ending.closed.won,
      closedNoSale: ending.closed.noSale,
      paid: ending.settled.paid,
      paymentFailed: ending.settled.paymentFailed,
      handedOver: ending.settled.handedOver + resolution.handedOver,
      settlementDeferred: ending.settled.deferred,
      actionRequired: ending.settled.actionRequired,
      recovered: resolution.recovered,
      actionExpired: resolution.expired,
      recoveryDeferred: resolution.deferred,
      paidOut: payouts.paidOut,
      payoutDeferred: payouts.deferred,
      remindersSent: expiry.remindersSent,
      forfeited: expiry.forfeited,
      expiryDeferred: expiry.deferred,
      payoutRemindersSent,
    };
  }

  openPaymentRecovery(rawToken: string, now: Date): Promise<PaymentRecoverySession> {
    return this.openRecovery.execute(rawToken, now);
  }

  runPaymentReconciliation(now: Date): Promise<ReconcileTotals> {
    return this.reconcilePayments.execute(now);
  }

  reconcilePaymentIntent(paymentIntentId: StripePaymentIntentId): Promise<ReconciliationResult> {
    return this.reconcilePayments.executeFor(paymentIntentId);
  }

  private async closeThenSettle(now: Date): Promise<{ closed: CloseTotals; settled: SettleTotals }> {
    const closed = await this.guarded('close', () => this.closeAuctions.execute(now), NO_CLOSES);
    const settled = await this.guarded('settle', () => this.settleAuctions.execute(now), NO_SETTLEMENTS);

    return { closed, settled };
  }

  private async materializeThenOpen(
    now: Date,
  ): Promise<{ materialized: number; preOpenNudged: number; opened: number; heldNotified: number }> {
    const materialized = await this.guarded('materialize', () => this.materializeAuctions.execute(now), 0);
    const preOpenNudged = await this.guarded('notify_pre_open', () => this.notifyPreOpenPayouts.execute(now), 0);
    const opened = await this.guarded('open', () => this.openAuctions.execute(now), 0);
    const heldNotified = await this.guarded('notify_held', () => this.notifyHeldAuctions.execute(now), 0);

    return { materialized, preOpenNudged, opened, heldNotified };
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
