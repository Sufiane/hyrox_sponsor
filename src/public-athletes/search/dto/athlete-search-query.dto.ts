import {
  ATHLETE_SEARCH_QUERY_MAX_LENGTH,
  ATHLETE_SEARCH_GENDERS,
  ATHLETE_SEARCH_RACE_WITHIN_DAYS,
  DEFAULT_ATHLETE_SEARCH_LIMIT,
  MAX_ATHLETE_SEARCH_LIMIT,
  RACE_DIVISIONS,
  type AthleteSearchGender,
  type AthleteSearchRaceWithinDays,
  type RaceDivisionCode,
} from '@hyrox-sponsor/shared/athlete-search';
import { Transform, Type } from 'class-transformer';
import { Equals, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { raceId, type RaceId } from '../../../common/ids';

const CURSOR_MAX_LENGTH = 200;
const SORT_PARAM_MAX_LENGTH = 20;
const COUNTRY_PARAM_MAX_LENGTH = 8;

export class AthleteSearchQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(ATHLETE_SEARCH_QUERY_MAX_LENGTH)
  q?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? raceId(value) : value))
  @IsString()
  raceId?: RaceId;

  @IsOptional()
  @IsIn(RACE_DIVISIONS)
  division?: RaceDivisionCode;

  @IsOptional()
  @IsIn(ATHLETE_SEARCH_GENDERS)
  gender?: AthleteSearchGender;

  @IsOptional()
  @Type(() => Number)
  @IsIn(ATHLETE_SEARCH_RACE_WITHIN_DAYS)
  raceWithinDays?: AthleteSearchRaceWithinDays;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value))
  @Equals(true)
  hasOpenAuctions?: true;

  @IsOptional()
  @IsString()
  @MaxLength(COUNTRY_PARAM_MAX_LENGTH)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SORT_PARAM_MAX_LENGTH)
  sort?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SORT_PARAM_MAX_LENGTH)
  dir?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SORT_PARAM_MAX_LENGTH)
  trustBand?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ATHLETE_SEARCH_LIMIT)
  limit: number = DEFAULT_ATHLETE_SEARCH_LIMIT;

  @IsOptional()
  @IsString()
  @MaxLength(CURSOR_MAX_LENGTH)
  cursor?: string;
}
