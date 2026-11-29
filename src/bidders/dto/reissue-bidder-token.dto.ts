import { IsString, Matches, MaxLength } from 'class-validator';

const CLIENT_SECRET_MAX_LENGTH = 255;
const CLIENT_SECRET_PATTERN = /^seti_[A-Za-z0-9]+_secret_[A-Za-z0-9]+$/;

export class ReissueBidderTokenDto {
  @IsString()
  @MaxLength(CLIENT_SECRET_MAX_LENGTH)
  @Matches(CLIENT_SECRET_PATTERN)
  setupIntentClientSecret!: string;
}
