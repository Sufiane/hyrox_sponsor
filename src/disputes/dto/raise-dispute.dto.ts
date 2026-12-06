import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

const REASON_MAX_LENGTH = 1000;

export class RaiseDisputeDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, REASON_MAX_LENGTH)
  reason!: string;
}
