import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

const COUNTRY_INPUT_MAX_LENGTH = 8;

export class UpdateAthleteProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(COUNTRY_INPUT_MAX_LENGTH)
  country?: string | null;

  @IsOptional()
  @IsBoolean()
  countryPublic?: boolean;
}
