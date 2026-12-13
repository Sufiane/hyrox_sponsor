import type { ArgumentMetadata } from '@nestjs/common';
import { createValidationPipe } from '../../common/validation-pipe';
import { AthleteIdParamsDto } from './athlete-id-params.dto';
import { StrikeIdParamsDto } from './strike-id-params.dto';

const athleteMetadata: ArgumentMetadata = { type: 'param', metatype: AthleteIdParamsDto };
const strikeMetadata: ArgumentMetadata = { type: 'param', metatype: StrikeIdParamsDto };

describe('strike params dtos', () => {
  describe('AthleteIdParamsDto', () => {
    describe('when the id is valid', () => {
      it('trims it into a branded id', async () => {
        const result = (await createValidationPipe().transform(
          { athleteId: ' athlete-1 ' },
          athleteMetadata,
        )) as AthleteIdParamsDto;

        expect(result.athleteId).toBe('athlete-1');
      });
    });

    describe('when the id is blank', () => {
      it('rejects it', async () => {
        await expect(createValidationPipe().transform({ athleteId: '   ' }, athleteMetadata)).rejects.toThrow();
      });
    });
  });

  describe('StrikeIdParamsDto', () => {
    describe('when the id is valid', () => {
      it('trims it into a branded id', async () => {
        const result = (await createValidationPipe().transform(
          { strikeId: ' strike-1 ' },
          strikeMetadata,
        )) as StrikeIdParamsDto;

        expect(result.strikeId).toBe('strike-1');
      });
    });

    describe('when the id is longer than 64 characters', () => {
      it('rejects it', async () => {
        await expect(createValidationPipe().transform({ strikeId: 'a'.repeat(65) }, strikeMetadata)).rejects.toThrow();
      });
    });
  });
});
