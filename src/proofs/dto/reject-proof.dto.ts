import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { ReviewedProofDto } from './reviewed-proof.dto';

const REASON_MAX_LENGTH = 500;

export class RejectProofDto extends ReviewedProofDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, REASON_MAX_LENGTH)
  reason!: string;
}
