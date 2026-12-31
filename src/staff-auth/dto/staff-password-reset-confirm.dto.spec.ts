import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../common/validation-pipe';
import { StaffPasswordResetConfirmDto } from './staff-password-reset-confirm.dto';

const metadata: ArgumentMetadata = { type: 'body', metatype: StaffPasswordResetConfirmDto };

describe('StaffPasswordResetConfirmDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe.each([
    ['a 10 char password', 'a'.repeat(10)],
    ['a 128 char password', 'a'.repeat(128)],
  ])('when the body has %s', (_title, newPassword) => {
    it('accepts it', async () => {
      const result = (await createValidationPipe().transform(
        { token: 'raw', newPassword },
        metadata,
      )) as StaffPasswordResetConfirmDto;

      expect(result.newPassword).toBe(newPassword);
    });
  });

  describe.each([
    ['the token is missing', { newPassword: 'a'.repeat(10) }],
    ['the token is empty', { token: '', newPassword: 'a'.repeat(10) }],
    ['the token exceeds 255 chars', { token: 'x'.repeat(256), newPassword: 'a'.repeat(10) }],
    ['the password is missing', { token: 'raw' }],
    ['the password is 9 chars', { token: 'raw', newPassword: 'a'.repeat(9) }],
    ['the password is 129 chars', { token: 'raw', newPassword: 'a'.repeat(129) }],
    ['the password is not a string', { token: 'raw', newPassword: 1_234_567_890 }],
  ])('when %s', (_title, body) => {
    it('rejects with validation_failed', async () => {
      const result = createValidationPipe().transform(body, metadata);

      await expect(result).rejects.toThrow(BadRequestException);
      await expect(result).rejects.toThrow('validation_failed');
    });
  });
});
