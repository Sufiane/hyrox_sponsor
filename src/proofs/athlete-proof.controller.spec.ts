import { GUARDS_METADATA } from '@nestjs/common/constants';
import { UnauthorizedException } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AthleteId, AuctionId } from '../common/ids';
import { AthleteProofController } from './athlete-proof.controller';
import type { ConfirmProofDto } from './dto/confirm-proof.dto';
import type { AuctionIdParamsDto } from './dto/auction-id-params.dto';
import type { RequestProofUploadDto } from './dto/request-proof-upload.dto';
import { SponsorshipProofService } from './sponsorship-proof.service';

describe('AthleteProofController', () => {
  const athleteId = 'athlete-1' as AthleteId;
  const auctionId = 'auction-1' as AuctionId;
  const params = { auctionId } as AuctionIdParamsDto;
  let service: DeepMockProxy<SponsorshipProofService>;
  let controller: AthleteProofController;

  beforeEach(() => {
    service = mockDeep<SponsorshipProofService>();
    controller = new AthleteProofController(service);
  });

  it('is guarded by JwtAuthGuard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AthleteProofController)).toEqual([JwtAuthGuard]);
  });

  describe('requestUpload', () => {
    const body = { contentType: 'image/jpeg', sizeBytes: 10 } as RequestProofUploadDto;

    describe('when the athlete id is undefined', () => {
      it('throws unauthorized', () => {
        expect(() => controller.requestUpload(undefined, params, body)).toThrow(UnauthorizedException);
      });
    });

    describe('when authenticated', () => {
      it('delegates with the token athlete id', async () => {
        const output = { key: 'k', url: 'u', fields: {}, expiresAt: new Date() };

        service.requestUpload.mockResolvedValue(output as never);

        await expect(controller.requestUpload(athleteId, params, body)).resolves.toBe(output);
        expect(service.requestUpload).toHaveBeenCalledWith({
          athleteId,
          auctionId,
          contentType: 'image/jpeg',
          sizeBytes: 10,
        });
      });
    });
  });

  describe('confirm', () => {
    const body = { key: 'sponsorship-proofs/x/y.jpg' } as ConfirmProofDto;

    describe('when the athlete id is undefined', () => {
      it('throws unauthorized', () => {
        expect(() => controller.confirm(undefined, params, body)).toThrow(UnauthorizedException);
      });
    });

    describe('when authenticated', () => {
      it('delegates with the token athlete id', async () => {
        const output = { status: 'PENDING' as const, submittedAt: new Date() };

        service.confirm.mockResolvedValue(output);

        await expect(controller.confirm(athleteId, params, body)).resolves.toBe(output);
        expect(service.confirm).toHaveBeenCalledWith({ athleteId, auctionId, key: body.key });
      });
    });
  });

  describe('listOwn', () => {
    describe('when the athlete id is undefined', () => {
      it('throws unauthorized', async () => {
        await expect(controller.listOwn(undefined)).rejects.toThrow(UnauthorizedException);
      });
    });

    describe('when authenticated', () => {
      it('wraps the items', async () => {
        service.listOwn.mockResolvedValue([]);

        await expect(controller.listOwn(athleteId)).resolves.toEqual({ items: [] });
        expect(service.listOwn).toHaveBeenCalledWith(athleteId);
      });
    });
  });
});
