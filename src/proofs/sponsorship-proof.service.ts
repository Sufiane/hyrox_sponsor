import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../common/domain-error';
import type { AthleteId, AuctionId } from '../common/ids';
import { PROOF_SIGNED_URL_TTL_SECONDS } from '../common/proof-media-limits';
import { sponsorshipProofKey, type SponsorshipProofKey } from '../common/sponsorship-proof-key';
import { DocumentStorage } from '../storage/document-storage';
import { SponsorshipProofDb, type AwaitingProofRecord, type OwnProofRecord } from './sponsorship-proof.db';
import type { ReviewProofInput } from './usecases/review-proof/review-proof-input';
import { ReviewProofUsecase } from './usecases/review-proof/review-proof.usecase';
import type {
  ConfirmProofInput,
  ConfirmProofOutput,
  RequestProofUploadInput,
  RequestProofUploadOutput,
} from './usecases/submit-proof/submit-proof-input';
import { SubmitProofUsecase } from './usecases/submit-proof/submit-proof.usecase';

type SponsorshipProofRecord = NonNullable<Awaited<ReturnType<SponsorshipProofDb['findByAuctionId']>>>;

export const OWN_PROOFS_LIMIT = 50;
export const AWAITING_REVIEW_LIMIT = 50;

const MILLIS_PER_SECOND = 1000;

export type AwaitingReviewList = { items: AwaitingProofRecord[]; pendingTotal: number };

export type ProofMediaAccess = {
  url: string;
  expiresAt: Date;
  mediaKey: SponsorshipProofKey;
  mediaKind: SponsorshipProofRecord['mediaKind'];
  contentType: string;
};

@Injectable()
export class SponsorshipProofService {
  private readonly logger = new Logger(SponsorshipProofService.name);

  constructor(
    private readonly db: SponsorshipProofDb,
    private readonly submitProofUsecase: SubmitProofUsecase,
    private readonly storage: DocumentStorage,
    private readonly reviewProofUsecase: ReviewProofUsecase,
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

  async listAwaitingReview(): Promise<AwaitingReviewList> {
    const [items, pendingTotal] = await Promise.all([
      this.db.listAwaitingReview(AWAITING_REVIEW_LIMIT),
      this.db.countAwaitingReview(),
    ]);

    return { items, pendingTotal };
  }

  async getMediaAccess(auctionId: AuctionId): Promise<ProofMediaAccess> {
    const proof = await this.db.findByAuctionId(auctionId);

    if (!proof) {
      this.logger.warn(`No proof found for auction ${auctionId}`);

      throw new NotFoundError('proof_not_found');
    }

    const mediaKey = sponsorshipProofKey(proof.mediaKey);
    const url = await this.storage.signedGetUrl(mediaKey, PROOF_SIGNED_URL_TTL_SECONDS);

    return {
      url,
      expiresAt: new Date(Date.now() + PROOF_SIGNED_URL_TTL_SECONDS * MILLIS_PER_SECOND),
      mediaKey,
      mediaKind: proof.mediaKind,
      contentType: proof.contentType,
    };
  }

  reviewProof(input: ReviewProofInput): Promise<void> {
    return this.reviewProofUsecase.execute(input);
  }

  findExpirable(now: Date, after: AuctionId | null, take: number): Promise<AuctionId[]> {
    return this.db.findExpirable(now, after, take);
  }
}
