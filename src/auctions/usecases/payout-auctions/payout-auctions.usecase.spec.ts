import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { athleteId as toAthleteId, auctionId as toAuctionId, bidId as toBidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripeConnectAccountId, stripePaymentIntentId, stripeTransferId } from '../../../common/stripe-ids';
import { StripeGateway, type DisputeStatus, type IntentSnapshot } from '../../../stripe/stripe-gateway';
import { BATCH_SIZE } from '../../process-in-batches';
import { PAYOUT_LEASE_MILLIS, PayoutAuctionsUsecase } from './payout-auctions.usecase';
import { PayoutAuctionsUsecaseDb, type PayoutTarget } from './payout-auctions.usecase.db';
import { PayoutNotifier } from './payout-notifier';

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const auctionId = toAuctionId('auction-1');

function target(overrides: Partial<PayoutTarget> = {}): PayoutTarget {
  return {
    auctionId,
    attempt: 1,
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    athlete: {
      athleteId: toAthleteId('athlete-1'),
      name: 'Alex Runner',
      email: normalizeEmail('alex@example.com'),
      emailVerifiedAt: new Date('2026-11-01T00:00:00Z'),
      isBanned: false,
      connectAccountId: stripeConnectAccountId('acct_1'),
      detailsSubmitted: true,
      payoutsEnabled: true,
    },
    wonBid: { bidId: toBidId('bid-1'), amountCents: cents(10_000) },
    captured: { paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(10_000) },
    ...overrides,
  };
}

function intent(overrides: Partial<IntentSnapshot> = {}): IntentSnapshot {
  return {
    id: stripePaymentIntentId('pi_1'),
    status: 'succeeded',
    amountCents: cents(10_000),
    refundedCents: cents(0),
    disputed: false,
    dispute: null,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    origin: { kind: 'unknown' },
    ...overrides,
  };
}

function eligibleAthlete(): PayoutTarget['athlete'] {
  return target().athlete;
}

describe('PayoutAuctionsUsecase', () => {
  let db: DeepMockProxy<PayoutAuctionsUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let notifier: DeepMockProxy<PayoutNotifier>;
  let usecase: PayoutAuctionsUsecase;
  let error: MockInstance;

  beforeEach(async () => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    db = mockDeep<PayoutAuctionsUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    notifier = mockDeep<PayoutNotifier>();
    notifier.notify.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PayoutAuctionsUsecase,
        { provide: PayoutAuctionsUsecaseDb, useValue: db },
        { provide: StripeGateway, useValue: stripe },
        { provide: PayoutNotifier, useValue: notifier },
      ],
    }).compile();
    usecase = moduleRef.get(PayoutAuctionsUsecase);
    db.findDue.mockResolvedValueOnce([auctionId]).mockResolvedValue([]);
    db.claim.mockResolvedValue(true);
    db.loadPayout.mockResolvedValue(target());
    db.markCompleted.mockResolvedValue(true);
    stripe.findTransferForAuction.mockResolvedValue(null);
    stripe.retrieveIntent.mockResolvedValue(intent());
    stripe.createTransfer.mockResolvedValue({ outcome: 'transferred', transferId: stripeTransferId('tr_1') });
  });

  afterEach(() => {
    error.mockRestore();
  });

  it('looks for due auctions whose lease is older than five minutes', async () => {
    expect(staleBefore.getTime()).toBe(now.getTime() - PAYOUT_LEASE_MILLIS);

    await usecase.execute(now);

    expect(db.findDue).toHaveBeenCalledWith(staleBefore, null, BATCH_SIZE);
    expect(db.claim).toHaveBeenCalledWith(auctionId, now, staleBefore);
  });

  describe('when another instance holds the lease', () => {
    beforeEach(() => {
      db.claim.mockResolvedValue(false);
    });

    it('touches neither stripe nor the payout', async () => {
      const totals = await usecase.execute(now);

      expect(db.loadPayout).not.toHaveBeenCalled();
      expect(stripe.createTransfer).not.toHaveBeenCalled();
      expect(totals).toEqual({ paidOut: 0, deferred: 0 });
    });
  });

  describe('when the payout cannot be loaded', () => {
    beforeEach(() => {
      db.loadPayout.mockResolvedValue(null);
    });

    it('counts nothing', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 0 });
    });
  });

  describe('when the claim throws', () => {
    beforeEach(() => {
      db.claim.mockRejectedValue(new Error('db down'));
    });

    it('counts it deferred', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });
    });

    it('logs the deferral without an attempt count', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      expect(error).not.toHaveBeenCalledWith(expect.stringContaining('attempt'));
    });
  });

  describe('when the transfer throws', () => {
    beforeEach(() => {
      stripe.createTransfer.mockRejectedValue(new Error('network'));
    });

    it('counts it deferred', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });
    });

    it('logs the deferral with the attempt count', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('(attempt 1)'));
    });
  });

  describe('when there is no winning bid', () => {
    beforeEach(() => {
      db.loadPayout.mockResolvedValue(target({ wonBid: null }));
    });

    it('counts it deferred and skips stripe', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });

      expect(stripe.createTransfer).not.toHaveBeenCalled();
    });

    it('logs the missing bid at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
    });
  });

  describe('when there is no captured escrow', () => {
    beforeEach(() => {
      db.loadPayout.mockResolvedValue(target({ captured: null }));
    });

    it('counts it deferred and skips stripe', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });

      expect(stripe.createTransfer).not.toHaveBeenCalled();
    });
  });

  describe('when the captured amount does not match the winning bid', () => {
    beforeEach(() => {
      db.loadPayout.mockResolvedValue(
        target({ captured: { paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(9_000) } }),
      );
    });

    it('counts it deferred and skips stripe', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });

      expect(stripe.createTransfer).not.toHaveBeenCalled();
    });

    it('logs the mismatch at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('does not match'));
    });
  });

  describe.each([
    ['unverified email', { ...eligibleAthlete(), emailVerifiedAt: null }],
    ['banned athlete', { ...eligibleAthlete(), isBanned: true }],
    ['missing connect account', { ...eligibleAthlete(), connectAccountId: null }],
    ['details not submitted', { ...eligibleAthlete(), detailsSubmitted: false }],
    ['payouts not enabled', { ...eligibleAthlete(), payoutsEnabled: false }],
  ])('when the athlete has %s', (_label, athlete) => {
    beforeEach(() => {
      db.loadPayout.mockResolvedValue(target({ athlete }));
    });

    it('releases the claim without counting a deferral', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 0 });

      expect(db.releaseClaim).toHaveBeenCalledWith(auctionId);
    });

    it('skips stripe', async () => {
      await usecase.execute(now);

      expect(stripe.createTransfer).not.toHaveBeenCalled();
      expect(stripe.findTransferForAuction).not.toHaveBeenCalled();
    });
  });

  describe('when everything is eligible', () => {
    it('reads the captured intent with its dispute before transferring', async () => {
      await usecase.execute(now);

      expect(stripe.retrieveIntent).toHaveBeenCalledWith('pi_1', { withDispute: true });
    });

    it('creates the transfer for the net amount on the captured intent', async () => {
      await usecase.execute(now);

      expect(stripe.createTransfer).toHaveBeenCalledWith({
        auctionId,
        bidId: 'bid-1',
        athleteId: 'athlete-1',
        paymentIntentId: 'pi_1',
        destinationAccountId: 'acct_1',
        grossAmountCents: 10_000,
        commissionCents: 1_500,
        payoutCents: 8_500,
      });
    });

    it('marks completed with the commission and the gross lifetime increment', async () => {
      await usecase.execute(now);

      expect(db.markCompleted).toHaveBeenCalledWith({
        auctionId,
        athleteId: 'athlete-1',
        commissionCents: 1_500,
        lifetimeIncrementCents: 10_000,
        stripeTransferId: 'tr_1',
        paidOutAt: now,
      });
    });

    it('notifies the athlete and counts it paid out', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 1, deferred: 0 });

      expect(notifier.notify).toHaveBeenCalledWith(target(), cents(1_500), cents(8_500));
    });

    it('does not look up an existing transfer on the first attempt', async () => {
      await usecase.execute(now);

      expect(stripe.findTransferForAuction).not.toHaveBeenCalled();
    });
  });

  describe('when the charge was refunded', () => {
    beforeEach(() => {
      stripe.retrieveIntent.mockResolvedValue(intent({ refundedCents: cents(2_500) }));
    });

    it('does not transfer and releases the claim', async () => {
      await usecase.execute(now);

      expect(stripe.createTransfer).not.toHaveBeenCalled();
      expect(db.markCompleted).not.toHaveBeenCalled();
      expect(db.releaseClaim).toHaveBeenCalledWith(auctionId);
    });

    it('counts it deferred', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });
    });

    it('logs payout_blocked_charge_refunded at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('payout_blocked_charge_refunded'));
      expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
    });
  });

  describe.each<DisputeStatus>(['open', 'lost', 'other'])('when the dispute is %s', (dispute) => {
    beforeEach(() => {
      stripe.retrieveIntent.mockResolvedValue(intent({ disputed: true, dispute }));
    });

    it('does not transfer and releases the claim', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });

      expect(stripe.createTransfer).not.toHaveBeenCalled();
      expect(db.releaseClaim).toHaveBeenCalledWith(auctionId);
    });

    it('logs payout_blocked_charge_disputed at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('payout_blocked_charge_disputed'));
    });
  });

  describe('when the dispute was won', () => {
    beforeEach(() => {
      stripe.retrieveIntent.mockResolvedValue(intent({ disputed: true, dispute: 'won' }));
    });

    it('pays out', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 1, deferred: 0 });

      expect(stripe.createTransfer).toHaveBeenCalledTimes(1);
    });
  });

  describe('when disputed is true but the dispute status is unknown', () => {
    beforeEach(() => {
      stripe.retrieveIntent.mockResolvedValue(intent({ disputed: true, dispute: null }));
    });

    it('blocks the payout', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });

      expect(stripe.createTransfer).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(expect.stringContaining('payout_blocked_charge_disputed'));
    });
  });

  describe('when the charge is both refunded and disputed', () => {
    beforeEach(() => {
      stripe.retrieveIntent.mockResolvedValue(
        intent({ refundedCents: cents(10_000), disputed: true, dispute: 'lost' }),
      );
    });

    it('logs the refund and releases the claim once', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('payout_blocked_charge_refunded'));
      expect(db.releaseClaim).toHaveBeenCalledTimes(1);
    });
  });

  describe('when retrieving the intent throws', () => {
    beforeEach(() => {
      stripe.retrieveIntent.mockRejectedValue(new Error('network'));
    });

    it('counts it deferred, keeps the lease and creates no transfer', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });

      expect(stripe.createTransfer).not.toHaveBeenCalled();
      expect(db.releaseClaim).not.toHaveBeenCalled();
    });
  });

  describe('when the destination is not ready', () => {
    beforeEach(() => {
      stripe.createTransfer.mockResolvedValue({ outcome: 'destination_not_ready', reason: 'account_restricted' });
    });

    it('counts it deferred and keeps the lease', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 1 });

      expect(db.markCompleted).not.toHaveBeenCalled();
      expect(db.releaseClaim).not.toHaveBeenCalled();
    });

    it('logs the block at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('payout blocked'));
      expect(error).toHaveBeenCalledWith(expect.stringContaining('account_restricted'));
    });
  });

  describe('when a later attempt already has a transfer', () => {
    beforeEach(() => {
      db.loadPayout.mockResolvedValue(target({ attempt: 3 }));
      stripe.findTransferForAuction.mockResolvedValue(stripeTransferId('tr_existing'));
    });

    it('reuses it without creating a transfer', async () => {
      await usecase.execute(now);

      expect(stripe.findTransferForAuction).toHaveBeenCalledWith(auctionId);
      expect(stripe.createTransfer).not.toHaveBeenCalled();
    });

    it('still completes and counts it paid out', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 1, deferred: 0 });

      expect(db.markCompleted).toHaveBeenCalledWith(expect.objectContaining({ stripeTransferId: 'tr_existing' }));
    });

    describe('when the charge was since refunded', () => {
      beforeEach(() => {
        stripe.retrieveIntent.mockResolvedValue(intent({ refundedCents: cents(10_000) }));
      });

      it('skips the check and completes', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 1, deferred: 0 });

        expect(stripe.retrieveIntent).not.toHaveBeenCalled();
      });
    });
  });

  describe('when a later attempt has no existing transfer', () => {
    beforeEach(() => {
      db.loadPayout.mockResolvedValue(target({ attempt: 2 }));
    });

    it('creates the transfer', async () => {
      await usecase.execute(now);

      expect(stripe.findTransferForAuction).toHaveBeenCalledWith(auctionId);
      expect(stripe.createTransfer).toHaveBeenCalledTimes(1);
    });
  });

  describe('when another writer completed the auction first', () => {
    beforeEach(() => {
      db.markCompleted.mockResolvedValue(false);
    });

    it('counts nothing and skips the notification', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paidOut: 0, deferred: 0 });

      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  describe('when the first page is full', () => {
    beforeEach(() => {
      const fullPage = Array.from({ length: BATCH_SIZE }, (_, index) => toAuctionId(`auction-${index}`));
      db.findDue.mockReset();
      db.findDue.mockResolvedValueOnce(fullPage).mockResolvedValue([]);
      db.claim.mockResolvedValue(false);
    });

    it('fetches the next page after the last auction id', async () => {
      await usecase.execute(now);

      expect(db.findDue).toHaveBeenNthCalledWith(2, staleBefore, `auction-${BATCH_SIZE - 1}`, BATCH_SIZE);
    });
  });
});
