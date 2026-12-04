import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class PlaceBidDto {
  @IsInt()
  @Min(1)
  amountCents!: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  fallbackTosVersion?: string;
}
