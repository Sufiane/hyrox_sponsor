import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../common/validation-pipe';
import { RaiseDisputeDto } from './raise-dispute.dto';
import { ResolveDisputeDto } from './resolve-dispute.dto';

const raiseMetadata: ArgumentMetadata = { type: 'body', metatype: RaiseDisputeDto };
const resolveMetadata: ArgumentMetadata = { type: 'body', metatype: ResolveDisputeDto };

describe('dispute dtos', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('RaiseDisputeDto', () => {
    describe('when the reason is exactly 1000 characters', () => {
      it('accepts it', async () => {
        const result = (await createValidationPipe().transform(
          { reason: 'a'.repeat(1000) },
          raiseMetadata,
        )) as RaiseDisputeDto;

        expect(result.reason).toHaveLength(1000);
      });
    });

    describe('when the reason is invalid', () => {
      it.each([
        ['blank', '   '],
        ['1001 characters', 'a'.repeat(1001)],
        ['a number', 5],
        ['missing', undefined],
      ])('rejects with validation_failed for %s', async (_name, reason) => {
        const result = createValidationPipe().transform({ reason }, raiseMetadata);

        await expect(result).rejects.toThrow(BadRequestException);
        await expect(result).rejects.toThrow('validation_failed');
      });
    });
  });

  describe('ResolveDisputeDto', () => {
    describe('when the notes are exactly 1000 characters', () => {
      it('accepts them trimmed', async () => {
        const result = (await createValidationPipe().transform(
          { resolutionNotes: `  ${'a'.repeat(1000)}  ` },
          resolveMetadata,
        )) as ResolveDisputeDto;

        expect(result.resolutionNotes).toHaveLength(1000);
      });
    });

    describe('when the notes are omitted', () => {
      it('accepts them', async () => {
        const result = (await createValidationPipe().transform({}, resolveMetadata)) as ResolveDisputeDto;

        expect(result.resolutionNotes).toBeUndefined();
      });
    });

    describe('when the notes are too long', () => {
      it('rejects with validation_failed for 1001 characters', async () => {
        const result = createValidationPipe().transform({ resolutionNotes: 'a'.repeat(1001) }, resolveMetadata);

        await expect(result).rejects.toThrow(BadRequestException);
        await expect(result).rejects.toThrow('validation_failed');
      });
    });
  });
});
