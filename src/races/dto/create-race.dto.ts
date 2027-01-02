import { Transform } from 'class-transformer';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsDate, IsIn, IsString, Length, ValidateIf } from 'class-validator';
import { countryCode, type CountryCode } from '../../common/country-code';
import { ianaTimezone, type IanaTimezone } from '../../common/iana-timezone';
import { DIVISION, type RaceDivisionCode } from '../race-division';
import { RACE_RESULT_SOURCE, type RaceResultSourceCode } from '../race-result-source';
import { IsRaceDateInRange, parseRaceInstant } from './race-date';

export const TEXT_MAX_LENGTH = 120;

export function collapseWhitespace({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
}

export function parseTimezone({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? ianaTimezone(value) : value;
}

export function parseCountry({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? countryCode(value) : value;
}

export function WhenProvided(): PropertyDecorator {
  return ValidateIf((_object: unknown, value: unknown) => value !== undefined);
}

export class CreateRaceDto {
  @Transform(collapseWhitespace)
  @IsString()
  @Length(1, TEXT_MAX_LENGTH)
  name!: string;

  @Transform(({ value }: { value: unknown }) => parseRaceInstant(value))
  @IsDate()
  @IsRaceDateInRange()
  date!: Date;

  @Transform(parseTimezone)
  @IsString()
  timezone!: IanaTimezone;

  @Transform(collapseWhitespace)
  @IsString()
  @Length(1, TEXT_MAX_LENGTH)
  location!: string;

  @Transform(collapseWhitespace)
  @IsString()
  @Length(1, TEXT_MAX_LENGTH)
  venue!: string;

  @Transform(parseCountry)
  @IsString()
  country!: CountryCode;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(Object.values(DIVISION), { each: true })
  divisions!: RaceDivisionCode[];

  @WhenProvided()
  @IsIn(Object.values(RACE_RESULT_SOURCE))
  resultSource?: RaceResultSourceCode;
}
