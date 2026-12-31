import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../common/validation-pipe';
import { StaffPasswordResetRequestDto } from './staff-password-reset-request.dto';

const metadata: ArgumentMetadata = { type: 'body', metatype: StaffPasswordResetRequestDto };

describe('StaffPasswordResetRequestDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the email is valid', () => {
    it('accepts it', async () => {
      const result = (await createValidationPipe().transform(
        { email: 'jamie@example.com' },
        metadata,
      )) as StaffPasswordResetRequestDto;

      expect(result.email).toBe('jamie@example.com');
    });
  });

  describe.each([
    ['the email is missing', {}],
    ['the email is malformed', { email: 'not-an-email' }],
    ['the email exceeds 254 chars', { email: `${'a'.repeat(250)}@example.com` }],
  ])('when %s', (_title, body) => {
    it('rejects with validation_failed', async () => {
      const result = createValidationPipe().transform(body, metadata);

      await expect(result).rejects.toThrow(BadRequestException);
      await expect(result).rejects.toThrow('validation_failed');
    });
  });
});
