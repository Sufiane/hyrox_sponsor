import { Test } from '@nestjs/testing';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { SponsorshipProofService } from './sponsorship-proof.service';
import { SponsorshipProofDb } from './sponsorship-proof.db';
import { NotFoundError } from '../common/domain-error';
import type { AthleteId, AuctionId, StaffId } from '../common/ids';
import { sponsorshipProofKey } from '../common/sponsorship-proof-key';
import { DocumentStorage } from '../storage/document-storage';
import type { ReviewProofInput } from './usecases/review-proof/review-proof-input';
import { ReviewProofUsecase } from './usecases/review-proof/review-proof.usecase';
import { SubmitProofUsecase } from './usecases/submit-proof/submit-proof.usecase';

describe('SponsorshipProofService', () => {
  let db: DeepMockProxy<SponsorshipProofDb>;
  let usecase: DeepMockProxy<SubmitProofUsecase>;
  let reviewUsecase: DeepMockProxy<ReviewProofUsecase>;
  let storage: DeepMockProxy<DocumentStorage>;
  let service: SponsorshipProofService;

  beforeEach(async () => {
    db = mockDeep<SponsorshipProofDb>();
    usecase = mockDeep<SubmitProofUsecase>();
    reviewUsecase = mockDeep<ReviewProofUsecase>();
    storage = mockDeep<DocumentStorage>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        SponsorshipProofService,
        { provide: SponsorshipProofDb, useValue: db },
        { provide: SubmitProofUsecase, useValue: usecase },
        { provide: DocumentStorage, useValue: storage },
        { provide: ReviewProofUsecase, useValue: reviewUsecase },
      ],
    }).compile();
    service = moduleRef.get(SponsorshipProofService);
  });

  describe('getByAuctionId', () => {
    describe('when a proof has been submitted', () => {
      const proof = { id: 'proof-1', auctionId: 'auction-1' };

      beforeEach(() => {
        db.findByAuctionId.mockResolvedValue(proof as never);
      });

      it('returns it', async () => {
        const result = await service.getByAuctionId('auction-1' as AuctionId);

        expect(result).toEqual(proof);
      });
    });

    describe('when no proof has been submitted', () => {
      beforeEach(() => {
        db.findByAuctionId.mockResolvedValue(null);
      });

      it('returns null', async () => {
        const result = await service.getByAuctionId('auction-1' as AuctionId);

        expect(result).toBeNull();
      });
    });
  });

  describe('requestUpload', () => {
    it('delegates to the usecase', async () => {
      const input = {
        athleteId: 'a' as AthleteId,
        auctionId: 'x' as AuctionId,
        contentType: 'image/jpeg',
        sizeBytes: 1,
      };
      const output = { key: 'k', url: 'u', fields: {}, expiresAt: new Date() };

      usecase.requestUpload.mockResolvedValue(output as never);

      await expect(service.requestUpload(input)).resolves.toBe(output);
      expect(usecase.requestUpload).toHaveBeenCalledWith(input);
    });
  });

  describe('confirm', () => {
    it('delegates to the usecase execute', async () => {
      const input = { athleteId: 'a' as AthleteId, auctionId: 'x' as AuctionId, key: 'k' };
      const output = { status: 'PENDING' as const, submittedAt: new Date() };

      usecase.execute.mockResolvedValue(output);

      await expect(service.confirm(input)).resolves.toBe(output);
      expect(usecase.execute).toHaveBeenCalledWith(input);
    });
  });

  describe('listOwn', () => {
    it('lists the athlete awaiting proofs with the page cap', async () => {
      db.listOwnAwaiting.mockResolvedValue([]);

      await expect(service.listOwn('a' as AthleteId)).resolves.toEqual([]);
      expect(db.listOwnAwaiting).toHaveBeenCalledWith('a', 50);
    });
  });

  describe('listAwaitingReview', () => {
    describe('when more proofs await review than the cap', () => {
      it('returns the capped items with the full pending total', async () => {
        const items = [{ auctionId: 'x' }];

        db.listAwaitingReview.mockResolvedValue(items as never);
        db.countAwaitingReview.mockResolvedValue(120);

        await expect(service.listAwaitingReview()).resolves.toEqual({ items, pendingTotal: 120 });
        expect(db.listAwaitingReview).toHaveBeenCalledWith(50);
      });
    });
  });

  describe('getMediaAccess', () => {
    const mediaKey = sponsorshipProofKey('sponsorship-proofs/au1/123e4567-e89b-12d3-a456-426614174000.mp4');

    describe('when the proof exists', () => {
      beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
        db.findByAuctionId.mockResolvedValue({
          mediaKey,
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
          reviewStatus: 'APPROVED',
        } as never);
        storage.signedGetUrl.mockResolvedValue('https://signed');
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('signs the key for 300 seconds and returns the access', async () => {
        await expect(service.getMediaAccess('au1' as AuctionId)).resolves.toEqual({
          url: 'https://signed',
          expiresAt: new Date('2026-12-05T10:05:00Z'),
          mediaKey,
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
        });
        expect(storage.signedGetUrl).toHaveBeenCalledWith(mediaKey, 300);
      });
    });

    describe('when there is no proof', () => {
      beforeEach(() => {
        db.findByAuctionId.mockResolvedValue(null);
      });

      it('throws proof_not_found without touching storage', async () => {
        await expect(service.getMediaAccess('au1' as AuctionId)).rejects.toThrow(NotFoundError);
        await expect(service.getMediaAccess('au1' as AuctionId)).rejects.toThrow('proof_not_found');
        expect(storage.signedGetUrl).not.toHaveBeenCalled();
      });
    });
  });

  describe('reviewProof', () => {
    describe('when reviewing a proof', () => {
      it('delegates to the usecase once', async () => {
        const input: ReviewProofInput = {
          auctionId: 'x' as AuctionId,
          decision: 'APPROVE',
          reviewerId: 'staff-1' as StaffId,
          reviewedMediaKey: sponsorshipProofKey('sponsorship-proofs/au1/123e4567-e89b-12d3-a456-426614174000.mp4'),
          reason: null,
        };

        reviewUsecase.execute.mockResolvedValue(undefined);

        await expect(service.reviewProof(input)).resolves.toBeUndefined();
        expect(reviewUsecase.execute).toHaveBeenCalledOnce();
        expect(reviewUsecase.execute).toHaveBeenCalledWith(input);
      });
    });
  });

  describe('findExpirable', () => {
    it('passes the paging arguments to the db', async () => {
      const now = new Date();

      db.findExpirable.mockResolvedValue(['x' as AuctionId]);

      await expect(service.findExpirable(now, null, 10)).resolves.toEqual(['x']);
      expect(db.findExpirable).toHaveBeenCalledWith(now, null, 10);
    });
  });
});
