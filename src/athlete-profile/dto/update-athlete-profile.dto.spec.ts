import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../common/validation-pipe';
import { UpdateAthleteProfileDto } from './update-athlete-profile.dto';

const metadata: ArgumentMetadata = { type: 'body', metatype: UpdateAthleteProfileDto };

function parse(body: Record<string, unknown>): Promise<UpdateAthleteProfileDto> {
  return createValidationPipe().transform(body, metadata) as Promise<UpdateAthleteProfileDto>;
}

describe('UpdateAthleteProfileDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when only country is given', () => {
    it('accepts it', async () => {
      const result = await parse({ country: 'ES' });

      expect(result.country).toBe('ES');
      expect(result.countryPublic).toBeUndefined();
    });
  });

  describe('when only countryPublic is given', () => {
    it('accepts it', async () => {
      const result = await parse({ countryPublic: true });

      expect(result.countryPublic).toBe(true);
      expect(result.country).toBeUndefined();
    });
  });

  describe('when country is null', () => {
    it('keeps the null', async () => {
      const result = await parse({ country: null });

      expect(result.country).toBeNull();
    });
  });

  describe('when no key is given', () => {
    it('accepts the empty body so the service can reject it', async () => {
      await expect(parse({})).resolves.toBeInstanceOf(UpdateAthleteProfileDto);
    });
  });

  describe.each([
    ['country is a number', { country: 42 }],
    ['countryPublic is a string', { countryPublic: 'true' }],
    ['an unknown key is sent', { country: 'ES', extra: 1 }],
    ['country exceeds 8 chars', { country: 'x'.repeat(9) }],
  ])('when %s', (_title, body) => {
    it('rejects with validation_failed', async () => {
      const result = parse(body);

      await expect(result).rejects.toThrow(BadRequestException);
      await expect(result).rejects.toThrow('validation_failed');
    });
  });
});
