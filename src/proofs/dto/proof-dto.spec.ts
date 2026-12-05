import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { InvalidValueError } from '../../common/domain-error';
import { PROOF_VIDEO_MAX_BYTES } from '../../common/proof-media-limits';
import { AuctionIdParamsDto } from './auction-id-params.dto';
import { ConfirmProofDto } from './confirm-proof.dto';
import { RequestProofUploadDto } from './request-proof-upload.dto';

describe('proof dtos', () => {
  describe('RequestProofUploadDto', () => {
    it.each([
      [{ contentType: 'image/jpeg', sizeBytes: 1 }, 0],
      [{ contentType: '', sizeBytes: 1 }, 1],
      [{ contentType: 'image/jpeg', sizeBytes: 0 }, 1],
      [{ contentType: 'image/jpeg', sizeBytes: 1.5 }, 1],
      [{ contentType: 'video/mp4', sizeBytes: PROOF_VIDEO_MAX_BYTES }, 0],
      [{ contentType: 'video/mp4', sizeBytes: PROOF_VIDEO_MAX_BYTES + 1 }, 1],
    ])('validates %j with %i errors', async (plain, count) => {
      const errors = await validate(plainToInstance(RequestProofUploadDto, plain));

      expect(errors).toHaveLength(count);
    });
  });

  describe('ConfirmProofDto', () => {
    it.each([
      [{ key: 'a' }, 0],
      [{ key: '' }, 1],
      [{ key: 'x'.repeat(201) }, 1],
      [{}, 1],
    ])('validates %j with %i errors', async (plain, count) => {
      const errors = await validate(plainToInstance(ConfirmProofDto, plain));

      expect(errors).toHaveLength(count);
    });
  });

  describe('AuctionIdParamsDto', () => {
    describe('when the auction id is malformed', () => {
      it('throws invalid value, which the domain filter maps to 400', () => {
        expect(() => plainToInstance(AuctionIdParamsDto, { auctionId: '   ' })).toThrow(
          new InvalidValueError('auction_id_invalid'),
        );
      });
    });

    describe('when the auction id is well formed', () => {
      it('keeps it', () => {
        expect(plainToInstance(AuctionIdParamsDto, { auctionId: 'ckabc123' }).auctionId).toBe('ckabc123');
      });
    });
  });
});
