import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { BidderTokenService } from '../../../bidders/bidder-token.service';
import { ConflictError, InvalidValueError, NotFoundError, UnauthorizedError } from '../../../common/domain-error';
import type { NormalizedEmail } from '../../../common/email';
import type { AuctionId, BidderId, BidId, DisputeId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import { DisputeNotifier } from '../../dispute-notifier';
import type { RaiseDisputeInput } from './raise-dispute-input';
import { RaiseDisputeUsecase } from './raise-dispute.usecase';
import { RaiseDisputeUsecaseDb, type RaiseContext, type RaisingBidder } from './raise-dispute.usecase.db';

const auctionId = 'auction-1' as AuctionId;
const bidderIdValue = 'bidder-1' as BidderId;
const otherBidderId = 'bidder-2' as BidderId;
const disputeIdValue = 'dispute-1' as DisputeId;
const bidIdValue = 'bid-1' as BidId;
const capturedAmount = cents(15_000);
const base: RaiseDisputeInput = { auctionId, bidderToken: 'token-1', reason: 'no sponsorship' };

function bidder(overrides: Partial<RaisingBidder> = {}): RaisingBidder {
  return { id: bidderIdValue, email: 'bidder@example.com' as NormalizedEmail, tokenVersion: 1, ...overrides };
}

function context(overrides: Partial<RaiseContext> = {}): RaiseContext {
  return {
    outcome: 'AWAITING_PROOF',
    wonBid: { bidId: bidIdValue, bidderId: bidderIdValue, amountCents: capturedAmount },
    captured: { paymentIntentId: stripePaymentIntentId('pi_123'), amountCents: capturedAmount },
    openDispute: null,
    ...overrides,
  };
}

describe('RaiseDisputeUsecase', () => {
  let db: DeepMockProxy<RaiseDisputeUsecaseDb>;
  let tokens: DeepMockProxy<BidderTokenService>;
  let disputeNotifier: DeepMockProxy<DisputeNotifier>;
  let usecase: RaiseDisputeUsecase;
  let warn: MockInstance;

  beforeEach(async () => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<RaiseDisputeUsecaseDb>();
    tokens = mockDeep<BidderTokenService>();
    disputeNotifier = mockDeep<DisputeNotifier>();
    disputeNotifier.raised.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        RaiseDisputeUsecase,
        { provide: RaiseDisputeUsecaseDb, useValue: db },
        { provide: BidderTokenService, useValue: tokens },
        { provide: DisputeNotifier, useValue: disputeNotifier },
      ],
    }).compile();
    usecase = moduleRef.get(RaiseDisputeUsecase);
    tokens.verify.mockResolvedValue({ bidderId: bidderIdValue, tokenVersion: 1 });
    tokens.assertCurrent.mockReturnValue(undefined);
    db.findBidder.mockResolvedValue(bidder());
    db.findRaiseContext.mockResolvedValue(context());
    db.raise.mockResolvedValue({ created: true, disputeId: disputeIdValue });
    db.findNotifyContext.mockResolvedValue({
      zone: 'LEFT_PEC',
      raceName: 'Hyrox London',
      athleteName: 'Alex Runner',
      athleteEmail: 'alex@example.com' as NormalizedEmail,
    });
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the reason is blank', () => {
    it.each(['', '   '])('throws reason_required for %j', async (reason) => {
      await expect(usecase.execute({ ...base, reason })).rejects.toThrow(new InvalidValueError('reason_required'));
      expect(db.raise).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when the token does not identify a bidder', () => {
    it('throws bidder_token_required', async () => {
      db.findBidder.mockResolvedValue(null);

      await expect(usecase.execute(base)).rejects.toThrow(new UnauthorizedError('bidder_token_required'));
      expect(db.raise).not.toHaveBeenCalled();
    });
  });

  describe('when the token verification fails', () => {
    it('propagates the unauthorized error', async () => {
      tokens.verify.mockRejectedValue(new UnauthorizedError('bidder_token_required'));

      await expect(usecase.execute(base)).rejects.toThrow('bidder_token_required');
      expect(db.raise).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder token is stale', () => {
    it('propagates the unauthorized error without raising', async () => {
      tokens.assertCurrent.mockImplementation(() => {
        throw new UnauthorizedError('bidder_token_required');
      });

      await expect(usecase.execute(base)).rejects.toThrow('bidder_token_required');
      expect(db.raise).not.toHaveBeenCalled();
      expect(tokens.assertCurrent).toHaveBeenCalled();
    });
  });

  describe('when the won bid has no captured escrow row', () => {
    it('throws captured_amount_mismatch with an error log', async () => {
      db.findRaiseContext.mockResolvedValue(context({ captured: null }));

      await expect(usecase.execute(base)).rejects.toThrow(new InvalidValueError('captured_amount_mismatch'));
      expect(db.raise).not.toHaveBeenCalled();
    });
  });

  describe('when the auction does not exist', () => {
    it('throws auction_not_found', async () => {
      db.findRaiseContext.mockResolvedValue(null);

      await expect(usecase.execute(base)).rejects.toThrow(new NotFoundError('auction_not_found'));
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when the bidder is not the winner', () => {
    it('throws auction_not_found', async () => {
      db.findRaiseContext.mockResolvedValue(
        context({ wonBid: { bidId: bidIdValue, bidderId: otherBidderId, amountCents: capturedAmount } }),
      );

      await expect(usecase.execute(base)).rejects.toThrow(new NotFoundError('auction_not_found'));
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when the auction has no won bid', () => {
    it('throws auction_not_found', async () => {
      db.findRaiseContext.mockResolvedValue(context({ wonBid: null }));

      await expect(usecase.execute(base)).rejects.toThrow(new NotFoundError('auction_not_found'));
    });
  });

  describe('when the auction outcome is not eligible', () => {
    it.each(['COMPLETED', 'DISPUTED', 'PAYMENT_PENDING', 'REFUNDED', 'PENDING'] as const)(
      'throws dispute_not_eligible for %s',
      async (outcome) => {
        db.findRaiseContext.mockResolvedValue(context({ outcome }));

        await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_not_eligible'));
        expect(db.raise).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalled();
      },
    );
  });

  describe('when the outcome is ineligible and no escrow is captured', () => {
    it('throws dispute_not_eligible instead of captured_amount_mismatch', async () => {
      db.findRaiseContext.mockResolvedValue(context({ outcome: 'PAYMENT_PENDING', captured: null }));

      await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_not_eligible'));
      expect(db.raise).not.toHaveBeenCalled();
    });
  });

  describe('when an open dispute already exists', () => {
    it('throws dispute_already_open', async () => {
      db.findRaiseContext.mockResolvedValue(context({ openDispute: { id: disputeIdValue, status: 'OPEN' } }));

      await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_already_open'));
      expect(db.raise).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder wins a captured auction in AWAITING_PROOF', () => {
    it('raises and returns the open dispute', async () => {
      const result = await usecase.execute(base);

      expect(db.raise).toHaveBeenCalledWith({ auctionId, bidderId: bidderIdValue, reason: 'no sponsorship' });
      expect(result).toEqual({ disputeId: disputeIdValue, auctionId, status: 'OPEN' });
    });
  });

  describe('when the bidder wins a captured auction in PROOF_APPROVED', () => {
    it('raises and returns the open dispute', async () => {
      db.findRaiseContext.mockResolvedValue(context({ outcome: 'PROOF_APPROVED' }));

      const result = await usecase.execute(base);

      expect(result).toEqual({ disputeId: disputeIdValue, auctionId, status: 'OPEN' });
    });
  });

  describe('when the dispute is raised', () => {
    it('notifies the bidder and the athlete without the reason', async () => {
      await usecase.execute(base);

      expect(disputeNotifier.raised).toHaveBeenCalledWith(
        expect.objectContaining({
          disputeId: disputeIdValue,
          bidderEmail: 'bidder@example.com',
          athleteEmail: 'alex@example.com',
          amountCents: capturedAmount,
        }),
      );
      expect(JSON.stringify(disputeNotifier.raised.mock.calls)).not.toContain('no sponsorship');
    });

    describe('when the notify context is missing', () => {
      it('still succeeds and sends nothing', async () => {
        db.findNotifyContext.mockResolvedValue(null);

        await expect(usecase.execute(base)).resolves.toEqual({ disputeId: disputeIdValue, auctionId, status: 'OPEN' });
        expect(disputeNotifier.raised).not.toHaveBeenCalled();
      });
    });

    describe('when the notify context read throws', () => {
      it('still succeeds', async () => {
        db.findNotifyContext.mockRejectedValue(new Error('db down'));

        await expect(usecase.execute(base)).resolves.toEqual({ disputeId: disputeIdValue, auctionId, status: 'OPEN' });
      });
    });
  });

  describe('when raising fails', () => {
    it('notifies nobody', async () => {
      db.raise.mockResolvedValue({ created: false });
      db.findRaiseContext.mockResolvedValueOnce(context()).mockResolvedValueOnce(context({ outcome: 'DISPUTED' }));

      await expect(usecase.execute(base)).rejects.toThrow(ConflictError);

      expect(disputeNotifier.raised).not.toHaveBeenCalled();
    });
  });

  describe('when the raise transaction misses', () => {
    beforeEach(() => {
      db.raise.mockResolvedValue({ created: false });
    });

    describe('when the re-read shows an open dispute', () => {
      it('throws dispute_already_open', async () => {
        db.findRaiseContext
          .mockResolvedValueOnce(context())
          .mockResolvedValueOnce(context({ openDispute: { id: disputeIdValue, status: 'OPEN' } }));

        await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_already_open'));
      });
    });

    describe('when the re-read still shows an eligible auction', () => {
      it('throws dispute_not_eligible', async () => {
        db.findRaiseContext.mockResolvedValue(context());

        await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_not_eligible'));
        expect(warn).toHaveBeenCalled();
      });
    });

    describe('when the re-read shows a stale bidder', () => {
      it('throws auction_not_found', async () => {
        db.findRaiseContext.mockResolvedValueOnce(context()).mockResolvedValueOnce(context({ wonBid: null }));

        await expect(usecase.execute(base)).rejects.toThrow(new NotFoundError('auction_not_found'));
      });
    });
  });
});
