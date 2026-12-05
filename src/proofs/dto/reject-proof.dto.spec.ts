import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { InvalidValueError } from '../../common/domain-error';
import { createValidationPipe } from '../../common/validation-pipe';
import { RejectProofDto } from './reject-proof.dto';

const metadata: ArgumentMetadata = { type: 'body', metatype: RejectProofDto };
const validKey = 'sponsorship-proofs/au1/123e4567-e89b-12d3-a456-426614174000.mp4';

describe('RejectProofDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the key and reason are valid', () => {
    it('exposes the key and the trimmed reason', async () => {
      const result = (await createValidationPipe().transform(
        { reviewedMediaKey: validKey, reason: '  blurry  ' },
        metadata,
      )) as RejectProofDto;

      expect(result.reviewedMediaKey).toBe(validKey);
      expect(result.reason).toBe('blurry');
    });
  });

  describe('when the reason is exactly 500 characters', () => {
    it('accepts it', async () => {
      const result = (await createValidationPipe().transform(
        { reviewedMediaKey: validKey, reason: 'a'.repeat(500) },
        metadata,
      )) as RejectProofDto;

      expect(result.reason).toHaveLength(500);
    });
  });

  describe('when the reason is invalid', () => {
    it.each([
      ['blank', '   '],
      ['501 characters', 'a'.repeat(501)],
      ['a number', 5],
      ['missing', undefined],
    ])('rejects with validation_failed for %s', async (_name, reason) => {
      const result = createValidationPipe().transform({ reviewedMediaKey: validKey, reason }, metadata);

      await expect(result).rejects.toThrow(BadRequestException);
      await expect(result).rejects.toThrow('validation_failed');
    });
  });

  describe('when the media key is malformed', () => {
    it('rejects with proof_key_invalid', async () => {
      const result = createValidationPipe().transform({ reviewedMediaKey: 'nope', reason: 'blurry' }, metadata);

      await expect(result).rejects.toThrow(InvalidValueError);
      await expect(result).rejects.toThrow('proof_key_invalid');
    });
  });
});
