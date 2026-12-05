import { Injectable } from '@nestjs/common';
import type { AthleteId, AuctionId } from '../common/ids';
import { SponsorshipProofDb, type OwnProofRecord } from './sponsorship-proof.db';
import type {
  ConfirmProofInput,
  ConfirmProofOutput,
  RequestProofUploadInput,
  RequestProofUploadOutput,
} from './usecases/submit-proof/submit-proof-input';
import { SubmitProofUsecase } from './usecases/submit-proof/submit-proof.usecase';

type SponsorshipProofRecord = NonNullable<Awaited<ReturnType<SponsorshipProofDb['findByAuctionId']>>>;

export const OWN_PROOFS_LIMIT = 50;

@Injectable()
export class SponsorshipProofService {
  constructor(
    private readonly db: SponsorshipProofDb,
    private readonly submitProofUsecase: SubmitProofUsecase,
  ) {}

  getByAuctionId(auctionId: AuctionId): Promise<SponsorshipProofRecord | null> {
    return this.db.findByAuctionId(auctionId);
  }

  requestUpload(input: RequestProofUploadInput): Promise<RequestProofUploadOutput> {
    return this.submitProofUsecase.requestUpload(input);
  }

  confirm(input: ConfirmProofInput): Promise<ConfirmProofOutput> {
    return this.submitProofUsecase.execute(input);
  }

  listOwn(athleteId: AthleteId): Promise<OwnProofRecord[]> {
    return this.db.listOwnAwaiting(athleteId, OWN_PROOFS_LIMIT);
  }

  findExpirable(now: Date, after: AuctionId | null, take: number): Promise<AuctionId[]> {
    return this.db.findExpirable(now, after, take);
  }
}
