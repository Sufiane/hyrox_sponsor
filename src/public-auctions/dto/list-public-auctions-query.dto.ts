import { DEFAULT_PUBLIC_AUCTION_LIMIT, MAX_PUBLIC_AUCTION_LIMIT } from '@hyrox-sponsor/shared/public-auction';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { athleteId, raceId, type AthleteId, type RaceId } from '../../common/ids';
import { ZONE_ORDER, type BodyZoneValue } from '../../zones/zone-order';

const CURSOR_MAX_LENGTH = 200;
const STATUS_PARAM_MAX_LENGTH = 20;

export class ListPublicAuctionsQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? raceId(value) : value))
  @IsString()
  raceId?: RaceId;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? athleteId(value) : value))
  @IsString()
  athleteId?: AthleteId;

  @IsOptional()
  @IsIn(ZONE_ORDER)
  zone?: BodyZoneValue;

  @IsOptional()
  @IsString()
  @MaxLength(STATUS_PARAM_MAX_LENGTH)
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PUBLIC_AUCTION_LIMIT)
  limit: number = DEFAULT_PUBLIC_AUCTION_LIMIT;

  @IsOptional()
  @IsString()
  @MaxLength(CURSOR_MAX_LENGTH)
  cursor?: string;
}
