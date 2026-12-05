import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../common/domain-error';
import type { AuctionId, StaffId } from '../common/ids';
import type { SponsorshipProofKey } from '../common/sponsorship-proof-key';
import { StaffGuard } from '../staff-auth/staff.guard';
import type { AuctionIdParamsDto } from './dto/auction-id-params.dto';
import type { RejectProofDto } from './dto/reject-proof.dto';
import type { ReviewedProofDto } from './dto/reviewed-proof.dto';
import { SponsorshipProofService, type AwaitingReviewList, type ProofMediaAccess } from './sponsorship-proof.service';
import { StaffProofReviewController } from './staff-proof-review.controller';

describe('StaffProofReviewController', () => {
  const staffId = 'staff-1' as StaffId;
  const auctionId = 'auction-1' as AuctionId;
  const reviewedMediaKey = 'sponsorship-proofs/au1/123e4567-e89b-12d3-a456-426614174000.mp4' as SponsorshipProofKey;
  const params = { auctionId } as AuctionIdParamsDto;
  let service: DeepMockProxy<SponsorshipProofService>;
  let controller: StaffProofReviewController;

  beforeEach(() => {
    service = mockDeep<SponsorshipProofService>();
    service.reviewProof.mockResolvedValue(undefined);
    controller = new StaffProofReviewController(service);
  });

  describe('class metadata', () => {
    it('applies StaffGuard at class level', () => {
      const guards = Reflect.getMetadata('__guards__', StaffProofReviewController) as unknown[];

      expect(guards).toContain(StaffGuard);
    });

    it.each(['approve', 'reject'] as const)('responds 204 for %s', (method) => {
      const status = Reflect.getMetadata('__httpCode__', StaffProofReviewController.prototype[method]) as number;

      expect(status).toBe(204);
    });

    it('sets Cache-Control no-store on the media url route', () => {
      const headers = Reflect.getMetadata('__headers__', StaffProofReviewController.prototype.getMediaUrl) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });

    it('sets Cache-Control no-store on the awaiting-review list route', () => {
      const headers = Reflect.getMetadata('__headers__', StaffProofReviewController.prototype.listAwaitingReview) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });
  });

  describe('listAwaitingReview', () => {
    it('returns the service result', async () => {
      const result = { items: [{ auctionId }], pendingTotal: 1 };
      service.listAwaitingReview.mockResolvedValue(result as unknown as AwaitingReviewList);

      await expect(controller.listAwaitingReview()).resolves.toBe(result);
    });
  });

  describe('getMediaUrl', () => {
    describe('when the proof has media', () => {
      it('returns the access object', async () => {
        const access = {
          url: 'https://signed',
          expiresAt: new Date(),
          mediaKey: reviewedMediaKey,
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
        };
        service.getMediaAccess.mockResolvedValue(access as unknown as ProofMediaAccess);

        await expect(controller.getMediaUrl(params)).resolves.toBe(access);
        expect(service.getMediaAccess).toHaveBeenCalledWith(auctionId);
      });
    });

    describe('when the proof is missing', () => {
      it('propagates the error', async () => {
        service.getMediaAccess.mockRejectedValue(new NotFoundError('proof_not_found'));

        await expect(controller.getMediaUrl(params)).rejects.toThrow('proof_not_found');
      });
    });
  });

  describe('approve', () => {
    const body = { reviewedMediaKey } as ReviewedProofDto;

    describe('when the request is valid', () => {
      it('reviews as APPROVE with the guard staff id and resolves undefined', async () => {
        await expect(controller.approve(staffId, params, body)).resolves.toBeUndefined();

        expect(service.reviewProof).toHaveBeenCalledWith({
          auctionId,
          decision: 'APPROVE',
          reviewerId: staffId,
          reviewedMediaKey,
          reason: null,
        });
      });
    });

    describe('when the proof is no longer pending', () => {
      it('propagates the conflict', async () => {
        service.reviewProof.mockRejectedValue(new ConflictError('proof_not_pending'));

        await expect(controller.approve(staffId, params, body)).rejects.toThrow('proof_not_pending');
      });
    });
  });

  describe('reject', () => {
    const body = { reviewedMediaKey, reason: 'blurry' } as RejectProofDto;

    describe('when the request is valid', () => {
      it('reviews as REJECT with the reason and the guard staff id', async () => {
        await expect(controller.reject(staffId, params, body)).resolves.toBeUndefined();

        expect(service.reviewProof).toHaveBeenCalledWith({
          auctionId,
          decision: 'REJECT',
          reviewerId: staffId,
          reviewedMediaKey,
          reason: 'blurry',
        });
      });
    });
  });
});
