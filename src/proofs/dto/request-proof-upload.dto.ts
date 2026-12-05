import { IsInt, IsString, Length, Min } from 'class-validator';

export class RequestProofUploadDto {
  @IsString()
  @Length(1, 100)
  contentType!: string;

  @IsInt()
  @Min(1)
  sizeBytes!: number;
}
