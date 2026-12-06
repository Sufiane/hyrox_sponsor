import { Test } from '@nestjs/testing';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../common/domain-error';
import type { AuctionId, DisputeId } from '../common/ids';
import { DisputeService } from './dispute.service';
import { DisputeDb, type AwaitingArbitrationRecord, type DisputeDetail } from './dispute.db';
import { RaiseDisputeUsecase } from './usecases/raise-dispute/raise-dispute.usecase';
import { ResolveDisputeUsecase } from './usecases/resolve-dispute/resolve-dispute.usecase';

describe('DisputeService', () => {
  let db: DeepMockProxy<DisputeDb>;
  let raiseUsecase: DeepMockProxy<RaiseDisputeUsecase>;
  let resolveUsecase: DeepMockProxy<ResolveDisputeUsecase>;
  let service: DisputeService;

  beforeEach(async () => {
    db = mockDeep<DisputeDb>();
    raiseUsecase = mockDeep<RaiseDisputeUsecase>();
    resolveUsecase = mockDeep<ResolveDisputeUsecase>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DisputeService,
        { provide: DisputeDb, useValue: db },
        { provide: RaiseDisputeUsecase, useValue: raiseUsecase },
        { provide: ResolveDisputeUsecase, useValue: resolveUsecase },
      ],
    }).compile();
    service = moduleRef.get(DisputeService);
  });

  describe('hasOpenDispute', () => {
    describe('when an OPEN dispute exists for the auction', () => {
      beforeEach(() => {
        db.findOpenForAuction.mockResolvedValue({ id: 'dispute-1', status: 'OPEN' } as never);
      });

      it('returns true', async () => {
        const result = await service.hasOpenDispute('auction-1' as AuctionId);

        expect(result).toBe(true);
      });
    });

    describe('when an ARBITRATION dispute exists for the auction', () => {
      beforeEach(() => {
        db.findOpenForAuction.mockResolvedValue({ id: 'dispute-2', status: 'ARBITRATION' } as never);
      });

      it('returns true', async () => {
        const result = await service.hasOpenDispute('auction-1' as AuctionId);

        expect(result).toBe(true);
      });
    });

    describe('when no open dispute exists for the auction', () => {
      beforeEach(() => {
        db.findOpenForAuction.mockResolvedValue(null);
      });

      it('returns false', async () => {
        const result = await service.hasOpenDispute('auction-1' as AuctionId);

        expect(result).toBe(false);
      });
    });
  });

  describe('resolve', () => {
    describe('when the usecase succeeds', () => {
      it('delegates the decision with the notes', async () => {
        resolveUsecase.execute.mockResolvedValue(undefined);
        const input = { disputeId: 'dispute-1' as DisputeId, decision: 'REFUND' as const, resolutionNotes: 'refunded' };

        await expect(service.resolve(input)).resolves.toBeUndefined();
        expect(resolveUsecase.execute).toHaveBeenCalledWith(input);
      });
    });

    describe('when the usecase rejects', () => {
      it('propagates the error', async () => {
        resolveUsecase.execute.mockRejectedValue(new ConflictError('dispute_already_resolved'));

        await expect(
          service.resolve({ disputeId: 'dispute-1' as DisputeId, decision: 'UPHOLD', resolutionNotes: null }),
        ).rejects.toThrow('dispute_already_resolved');
      });
    });
  });

  describe('raise', () => {
    describe('when the usecase succeeds', () => {
      it('delegates to the raise usecase', async () => {
        const result = {
          disputeId: 'dispute-1' as DisputeId,
          auctionId: 'auction-1' as AuctionId,
          status: 'OPEN' as const,
        };
        raiseUsecase.execute.mockResolvedValue(result);
        const input = { auctionId: 'auction-1' as AuctionId, bidderToken: 'token-1', reason: 'no sponsorship' };

        await expect(service.raise(input)).resolves.toBe(result);
        expect(raiseUsecase.execute).toHaveBeenCalledWith(input);
      });
    });

    describe('when the usecase rejects', () => {
      it('propagates the error', async () => {
        raiseUsecase.execute.mockRejectedValue(new ConflictError('dispute_not_eligible'));

        await expect(
          service.raise({ auctionId: 'auction-1' as AuctionId, bidderToken: 'token-1', reason: 'x' }),
        ).rejects.toThrow('dispute_not_eligible');
      });
    });
  });

  describe('listAwaitingArbitration', () => {
    describe('when disputes are awaiting arbitration', () => {
      it('returns items and the pending total', async () => {
        const items = [{ disputeId: 'dispute-1' } as AwaitingArbitrationRecord];
        db.listAwaitingArbitration.mockResolvedValue(items);
        db.countAwaitingArbitration.mockResolvedValue(152);

        await expect(service.listAwaitingArbitration()).resolves.toEqual({ items, pendingTotal: 152 });
        expect(db.listAwaitingArbitration).toHaveBeenCalledWith(50);
      });
    });
  });

  describe('getDetail', () => {
    const disputeId = 'dispute-1' as DisputeId;

    describe('when the dispute exists', () => {
      it('returns the detail', async () => {
        const detail = { dispute: { id: disputeId } } as unknown as DisputeDetail;
        db.findDetail.mockResolvedValue(detail);

        await expect(service.getDetail(disputeId)).resolves.toBe(detail);
      });
    });

    describe('when the dispute is missing', () => {
      it('throws dispute_not_found', async () => {
        db.findDetail.mockResolvedValue(null);

        await expect(service.getDetail(disputeId)).rejects.toThrow(new NotFoundError('dispute_not_found'));
      });
    });
  });

  describe('claim', () => {
    const disputeId = 'dispute-1' as DisputeId;

    describe('when the claim flips the dispute', () => {
      it('resolves without a further read', async () => {
        db.claim.mockResolvedValue(true);

        await expect(service.claim(disputeId)).resolves.toBeUndefined();
        expect(db.findDetail).not.toHaveBeenCalled();
      });
    });

    describe('when the claim misses on an already arbitrating dispute', () => {
      it('succeeds as a no-op', async () => {
        db.claim.mockResolvedValue(false);
        db.findDetail.mockResolvedValue({
          dispute: { id: disputeId, status: 'ARBITRATION' },
        } as unknown as DisputeDetail);

        await expect(service.claim(disputeId)).resolves.toBeUndefined();
      });
    });

    describe('when the claim misses on a resolved dispute', () => {
      it('throws dispute_already_resolved', async () => {
        db.claim.mockResolvedValue(false);
        db.findDetail.mockResolvedValue({
          dispute: { id: disputeId, status: 'RESOLVED_REFUND' },
        } as unknown as DisputeDetail);

        await expect(service.claim(disputeId)).rejects.toThrow(new ConflictError('dispute_already_resolved'));
      });
    });

    describe('when the claim misses on a missing dispute', () => {
      it('throws dispute_not_found', async () => {
        db.claim.mockResolvedValue(false);
        db.findDetail.mockResolvedValue(null);

        await expect(service.claim(disputeId)).rejects.toThrow(new NotFoundError('dispute_not_found'));
      });
    });
  });
});
