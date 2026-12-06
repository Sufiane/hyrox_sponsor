import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';

const NOTES_MAX_LENGTH = 1000;

export class ResolveDisputeDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @Length(0, NOTES_MAX_LENGTH)
  resolutionNotes?: string;
}
