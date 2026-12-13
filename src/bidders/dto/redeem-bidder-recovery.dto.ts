import { IsString, Length, Matches } from 'class-validator';

const RECOVERY_TOKEN_LENGTH = 43;

export class RedeemBidderRecoveryDto {
  @IsString()
  @Length(RECOVERY_TOKEN_LENGTH, RECOVERY_TOKEN_LENGTH)
  @Matches(/^[A-Za-z0-9_-]+$/)
  token!: string;
}
