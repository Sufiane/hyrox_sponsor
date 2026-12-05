import { Test } from '@nestjs/testing';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { SponsorshipProofService } from './sponsorship-proof.service';
import { SponsorshipProofDb } from './sponsorship-proof.db';
import type { AthleteId, AuctionId } from '../common/ids';
import { SubmitProofUsecase } from './usecases/submit-proof/submit-proof.usecase';

describe('SponsorshipProofService', () => {
  let db: DeepMockProxy<SponsorshipProofDb>;
  let usecase: DeepMockProxy<SubmitProofUsecase>;
  let service: SponsorshipProofService;

  beforeEach(async () => {
    db = mockDeep<SponsorshipProofDb>();
    usecase = mockDeep<SubmitProofUsecase>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        SponsorshipProofService,
        { provide: SponsorshipProofDb, useValue: db },
        { provide: SubmitProofUsecase, useValue: usecase },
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

  describe('findExpirable', () => {
    it('passes the paging arguments to the db', async () => {
      const now = new Date();

      db.findExpirable.mockResolvedValue(['x' as AuctionId]);

      await expect(service.findExpirable(now, null, 10)).resolves.toEqual(['x']);
      expect(db.findExpirable).toHaveBeenCalledWith(now, null, 10);
    });
  });
});
