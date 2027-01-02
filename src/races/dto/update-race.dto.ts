import { Transform } from 'class-transformer';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsDate, IsIn, IsString, Length } from 'class-validator';
import type { CountryCode } from '../../common/country-code';
import type { IanaTimezone } from '../../common/iana-timezone';
import { DIVISION, type RaceDivisionCode } from '../race-division';
import { RACE_RESULT_SOURCE, type RaceResultSourceCode } from '../race-result-source';
import { collapseWhitespace, parseCountry, parseTimezone, TEXT_MAX_LENGTH, WhenProvided } from './create-race.dto';
import { IsRaceDateInRange, parseRaceInstant } from './race-date';

export class UpdateRaceDto {
  @WhenProvided()
  @Transform(collapseWhitespace)
  @IsString()
  @Length(1, TEXT_MAX_LENGTH)
  name?: string;

  @WhenProvided()
  @Transform(({ value }: { value: unknown }) => parseRaceInstant(value))
  @IsDate()
  @IsRaceDateInRange()
  date?: Date;

  @WhenProvided()
  @Transform(parseTimezone)
  @IsString()
  timezone?: IanaTimezone;

  @WhenProvided()
  @Transform(collapseWhitespace)
  @IsString()
  @Length(1, TEXT_MAX_LENGTH)
  location?: string;

  @WhenProvided()
  @Transform(collapseWhitespace)
  @IsString()
  @Length(1, TEXT_MAX_LENGTH)
  venue?: string;

  @WhenProvided()
  @Transform(parseCountry)
  @IsString()
  country?: CountryCode;

  @WhenProvided()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(Object.values(DIVISION), { each: true })
  divisions?: RaceDivisionCode[];

  @WhenProvided()
  @IsIn(Object.values(RACE_RESULT_SOURCE))
  resultSource?: RaceResultSourceCode;
}
