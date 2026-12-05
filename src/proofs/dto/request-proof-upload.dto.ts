import { IsInt, IsString, Length, Max, Min } from 'class-validator';
import { PROOF_VIDEO_MAX_BYTES } from '../../common/proof-media-limits';

export class RequestProofUploadDto {
  @IsString()
  @Length(1, 100)
  contentType!: string;

  @IsInt()
  @Min(1)
  @Max(PROOF_VIDEO_MAX_BYTES)
  sizeBytes!: number;
}
