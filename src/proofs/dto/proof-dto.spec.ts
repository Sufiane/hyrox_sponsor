import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ConfirmProofDto } from './confirm-proof.dto';
import { RequestProofUploadDto } from './request-proof-upload.dto';

describe('proof dtos', () => {
  describe('RequestProofUploadDto', () => {
    it.each([
      [{ contentType: 'image/jpeg', sizeBytes: 1 }, 0],
      [{ contentType: '', sizeBytes: 1 }, 1],
      [{ contentType: 'image/jpeg', sizeBytes: 0 }, 1],
      [{ contentType: 'image/jpeg', sizeBytes: 1.5 }, 1],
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
});
