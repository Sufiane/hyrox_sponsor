import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';
import { sponsorshipProofKey, type SponsorshipProofKey } from '../../common/sponsorship-proof-key';

export class ReviewedProofDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? sponsorshipProofKey(value) : value))
  @IsString()
  reviewedMediaKey!: SponsorshipProofKey;
}
