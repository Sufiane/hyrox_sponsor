import { IsString, MaxLength, MinLength } from 'class-validator';

const TOKEN_MAX_LENGTH = 1024;

export class OpenPaymentRecoveryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(TOKEN_MAX_LENGTH)
  token!: string;
}
