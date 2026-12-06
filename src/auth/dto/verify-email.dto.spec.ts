import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../common/validation-pipe';
import { VerifyEmailDto } from './verify-email.dto';

const metadata: ArgumentMetadata = { type: 'body', metatype: VerifyEmailDto };

describe('VerifyEmailDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the token is a non-empty string', () => {
    it('accepts it', async () => {
      const result = (await createValidationPipe().transform({ token: 'raw-token' }, metadata)) as VerifyEmailDto;

      expect(result.token).toBe('raw-token');
    });
  });

  describe.each([
    ['the token is missing', {}],
    ['the token is empty', { token: '' }],
    ['the token is not a string', { token: 42 }],
    ['the token exceeds 255 chars', { token: 'x'.repeat(256) }],
  ])('when %s', (_title, body) => {
    it('rejects with validation_failed', async () => {
      const result = createValidationPipe().transform(body, metadata);

      await expect(result).rejects.toThrow(BadRequestException);
      await expect(result).rejects.toThrow('validation_failed');
    });
  });
});
