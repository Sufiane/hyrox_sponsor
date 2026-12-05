import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { InvalidValueError } from '../../common/domain-error';
import { createValidationPipe } from '../../common/validation-pipe';
import { ReviewedProofDto } from './reviewed-proof.dto';

const metadata: ArgumentMetadata = { type: 'body', metatype: ReviewedProofDto };
const validKey = 'sponsorship-proofs/au1/123e4567-e89b-12d3-a456-426614174000.mp4';

describe('ReviewedProofDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the media key is valid', () => {
    it('exposes the branded key', async () => {
      const result = (await createValidationPipe().transform(
        { reviewedMediaKey: validKey },
        metadata,
      )) as ReviewedProofDto;

      expect(result.reviewedMediaKey).toBe(validKey);
    });
  });

  describe('when the media key is malformed', () => {
    it('rejects with proof_key_invalid', async () => {
      const result = createValidationPipe().transform({ reviewedMediaKey: 'nope' }, metadata);

      await expect(result).rejects.toThrow(InvalidValueError);
      await expect(result).rejects.toThrow('proof_key_invalid');
    });
  });

  describe('when the media key is missing', () => {
    it('rejects with validation_failed', async () => {
      const result = createValidationPipe().transform({}, metadata);

      await expect(result).rejects.toThrow(BadRequestException);
      await expect(result).rejects.toThrow('validation_failed');
    });
  });
});
