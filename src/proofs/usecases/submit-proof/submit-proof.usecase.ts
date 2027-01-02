import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, ForbiddenError, InvalidValueError, NotFoundError } from '../../../common/domain-error';
import {
  PROOF_PHOTO_MAX_BYTES,
  PROOF_PHOTO_UPLOAD_URL_TTL_SECONDS,
  PROOF_VIDEO_UPLOAD_URL_TTL_SECONDS,
  PROOF_VIDEO_MAX_BYTES,
} from '../../../common/proof-media-limits';
import { detectProofMedia, type DetectedProofMedia } from '../../../common/proof-media-sniffer';
import {
  auctionIdOfProofKey,
  buildSponsorshipProofKey,
  sponsorshipProofKey,
  type ProofMediaExtension,
  type SponsorshipProofKey,
} from '../../../common/sponsorship-proof-key';
import { SPONSORSHIP_PROOF_STATUS } from '../../../common/sponsorship-proof-status';
import { ImageSanitizer } from '../../../media/image-sanitizer';
import { DocumentStorage } from '../../../storage/document-storage';
import type {
  ConfirmProofInput,
  ConfirmProofOutput,
  RequestProofUploadInput,
  RequestProofUploadOutput,
} from './submit-proof-input';
import { SubmitProofUsecaseDb, type ProofMediaKindCode, type ProofSubmissionRecord } from './submit-proof.usecase.db';

type DeclaredMedia = { extension: ProofMediaExtension; kind: ProofMediaKindCode };
type InspectedObject = { sizeBytes: number; media: DetectedProofMedia };

type StoredProof = { storedKey: SponsorshipProofKey; stored: InspectedObject };

const MILLIS_PER_SECOND = 1000;
const SNIFF_BYTES = 64;

const DECLARED_MEDIA: Record<string, DeclaredMedia> = {
  'image/jpeg': { extension: 'jpg', kind: 'PHOTO' },
  'image/png': { extension: 'png', kind: 'PHOTO' },
  'image/webp': { extension: 'webp', kind: 'PHOTO' },
  'video/mp4': { extension: 'mp4', kind: 'VIDEO' },
  'video/quicktime': { extension: 'mov', kind: 'VIDEO' },
};

const VIDEO_EXTENSIONS: readonly ProofMediaExtension[] = ['mp4', 'mov'];

function capFor(kind: ProofMediaKindCode): number {
  return kind === 'VIDEO' ? PROOF_VIDEO_MAX_BYTES : PROOF_PHOTO_MAX_BYTES;
}

function ttlFor(kind: ProofMediaKindCode): number {
  return kind === 'VIDEO' ? PROOF_VIDEO_UPLOAD_URL_TTL_SECONDS : PROOF_PHOTO_UPLOAD_URL_TTL_SECONDS;
}

function kindOfExtension(extension: ProofMediaExtension): ProofMediaKindCode {
  return VIDEO_EXTENSIONS.includes(extension) ? 'VIDEO' : 'PHOTO';
}

function extensionOfKey(key: SponsorshipProofKey): ProofMediaExtension {
  return key.slice(key.lastIndexOf('.') + 1) as ProofMediaExtension;
}

@Injectable()
export class SubmitProofUsecase {
  private readonly logger = new Logger(SubmitProofUsecase.name);

  constructor(
    private readonly db: SubmitProofUsecaseDb,
    private readonly storage: DocumentStorage,
    private readonly sanitizer: ImageSanitizer,
  ) {}

  async requestUpload(input: RequestProofUploadInput): Promise<RequestProofUploadOutput> {
    const record = await this.db.findForSubmission(input.auctionId);
    const now = new Date();

    this.assertEligible(input, record, now);

    const declared = DECLARED_MEDIA[input.contentType];

    if (declared == null) {
      this.logger.warn(`Auction ${input.auctionId} proof upload with unsupported type ${input.contentType}`);

      throw new InvalidValueError('proof_media_type_unsupported');
    }

    if (input.sizeBytes < 1 || input.sizeBytes > capFor(declared.kind)) {
      this.logger.warn(`Auction ${input.auctionId} proof upload declared ${input.sizeBytes} bytes`);

      throw new InvalidValueError('proof_media_too_large');
    }

    const key = buildSponsorshipProofKey(input.auctionId, declared.extension);
    const ttlSeconds = ttlFor(declared.kind);
    const post = await this.storage.createUploadPost(key, input.contentType, capFor(declared.kind), ttlSeconds);

    return {
      key,
      url: post.url,
      fields: post.fields,
      expiresAt: new Date(now.getTime() + ttlSeconds * MILLIS_PER_SECOND),
    };
  }

  async execute(input: ConfirmProofInput): Promise<ConfirmProofOutput> {
    const record = await this.db.findForSubmission(input.auctionId);
    const now = new Date();

    this.assertEligible(input, record, now);

    const uploadKey = this.parseKey(input, record);
    const uploaded = await this.inspectOrDelete(uploadKey, input);
    const { storedKey, stored } =
      uploaded.media.kind === 'PHOTO'
        ? await this.sanitizeToNewKey(uploadKey, input)
        : await this.copyToNewKey(uploadKey, uploaded, input);
    const submittedAt = new Date();

    await this.writeRow(input, record, storedKey, stored, submittedAt);
    await this.deleteQuietly(uploadKey);

    if (record.existing != null) {
      await this.deleteQuietly(record.existing.mediaKey);
    }

    return { status: 'PENDING', submittedAt };
  }

  private assertEligible(
    input: { athleteId: string; auctionId: string },
    record: ProofSubmissionRecord | null,
    now: Date,
  ): asserts record is ProofSubmissionRecord {
    if (!record || record.athleteId !== input.athleteId) {
      this.logger.warn(`Auction ${input.auctionId} not found for athlete ${input.athleteId}`);

      throw new NotFoundError('auction_not_found');
    }

    if (record.athleteIsBanned) {
      this.logger.warn(`Athlete ${input.athleteId} is banned and cannot submit a proof`);

      throw new ForbiddenError('athlete_banned');
    }

    if (record.outcome !== 'AWAITING_PROOF' || record.proofDeadlineAt == null) {
      if (record.outcome === 'AWAITING_PROOF') {
        this.logger.error(`Auction ${input.auctionId} is AWAITING_PROOF without a proof deadline`);
      } else {
        this.logger.warn(`Auction ${input.auctionId} is ${record.outcome}, not awaiting proof`);
      }

      throw new ConflictError('proof_not_awaiting');
    }

    if (record.raceDate.getTime() > now.getTime()) {
      this.logger.warn(`Auction ${input.auctionId} race has not started`);

      throw new ConflictError('race_not_started');
    }

    if (now.getTime() > record.proofDeadlineAt.getTime()) {
      this.logger.warn(`Auction ${input.auctionId} proof deadline has passed`);

      throw new ConflictError('proof_deadline_passed');
    }

    if (record.existing?.status === SPONSORSHIP_PROOF_STATUS.APPROVED) {
      this.logger.warn(`Auction ${input.auctionId} proof is already approved`);

      throw new ConflictError('proof_already_approved');
    }
  }

  private parseKey(input: ConfirmProofInput, record: ProofSubmissionRecord): SponsorshipProofKey {
    const key = sponsorshipProofKey(input.key);

    if (auctionIdOfProofKey(key) !== input.auctionId || key === record.existing?.mediaKey) {
      this.logger.warn(`Proof key ${input.key} does not belong to auction ${input.auctionId}`);

      throw new InvalidValueError('proof_key_invalid');
    }

    return key;
  }

  private async inspect(key: SponsorshipProofKey, input: ConfirmProofInput): Promise<InspectedObject> {
    const head = await this.storage.head(key);

    if (head === null) {
      this.logger.warn(`Proof object ${key} for auction ${input.auctionId} is missing`);

      throw new ConflictError('proof_object_missing');
    }

    const extension = extensionOfKey(key);

    if (head.sizeBytes < 1 || head.sizeBytes > capFor(kindOfExtension(extension))) {
      this.logger.warn(`Proof object ${key} has size ${head.sizeBytes}`);

      throw new InvalidValueError('proof_media_too_large');
    }

    const media = detectProofMedia(await this.storage.readRange(key, SNIFF_BYTES));

    if (media === null || media.extension !== extension) {
      this.logger.warn(`Proof object ${key} bytes do not match its declared type`);

      throw new InvalidValueError('proof_media_type_unsupported');
    }

    return { sizeBytes: head.sizeBytes, media };
  }

  private async inspectCopy(
    storedKey: SponsorshipProofKey,
    uploadKey: SponsorshipProofKey,
    input: ConfirmProofInput,
  ): Promise<InspectedObject> {
    try {
      return await this.inspectOrDelete(storedKey, input);
    } catch (error) {
      await this.deleteQuietly(uploadKey);

      throw error;
    }
  }

  private async sanitizeToNewKey(uploadKey: SponsorshipProofKey, input: ConfirmProofInput): Promise<StoredProof> {
    let storedKey: SponsorshipProofKey | null = null;

    try {
      const clean = await this.sanitizer.sanitize(await this.storage.read(uploadKey, PROOF_PHOTO_MAX_BYTES));
      const key = buildSponsorshipProofKey(input.auctionId, clean.extension);

      storedKey = key;
      await this.storage.put(key, clean.body, clean.contentType);

      return {
        storedKey: key,
        stored: {
          sizeBytes: clean.body.length,
          media: { kind: 'PHOTO', extension: clean.extension, contentType: clean.contentType },
        },
      };
    } catch (error) {
      this.logger.warn(`Proof photo ${uploadKey} for auction ${input.auctionId} could not be re-encoded`);
      await this.deleteQuietly(uploadKey);

      if (storedKey != null) {
        await this.deleteQuietly(storedKey);
      }

      throw error;
    }
  }

  private async copyToNewKey(
    uploadKey: SponsorshipProofKey,
    uploaded: InspectedObject,
    input: ConfirmProofInput,
  ): Promise<StoredProof> {
    const storedKey = buildSponsorshipProofKey(input.auctionId, uploaded.media.extension);

    await this.copyOrCleanup(uploadKey, storedKey);

    return { storedKey, stored: await this.inspectCopy(storedKey, uploadKey, input) };
  }

  private async copyOrCleanup(from: SponsorshipProofKey, to: SponsorshipProofKey): Promise<void> {
    try {
      await this.storage.copy(from, to);
    } catch (error) {
      await this.deleteQuietly(to);

      throw error;
    }
  }

  private async inspectOrDelete(key: SponsorshipProofKey, input: ConfirmProofInput): Promise<InspectedObject> {
    try {
      return await this.inspect(key, input);
    } catch (error) {
      await this.deleteQuietly(key);

      throw error;
    }
  }

  private async writeRow(
    input: ConfirmProofInput,
    record: ProofSubmissionRecord,
    storedKey: SponsorshipProofKey,
    stored: InspectedObject,
    at: Date,
  ): Promise<void> {
    let written: boolean;

    try {
      written = await this.persist(input, record, storedKey, stored, at);
    } catch (error) {
      await this.deleteQuietly(storedKey);

      throw error;
    }

    if (!written) {
      this.logger.warn(`Auction ${input.auctionId} proof changed during submission`);
      await this.deleteQuietly(storedKey);

      throw new ConflictError('proof_state_changed');
    }
  }

  private async persist(
    input: ConfirmProofInput,
    record: ProofSubmissionRecord,
    mediaKey: SponsorshipProofKey,
    stored: InspectedObject,
    at: Date,
  ): Promise<boolean> {
    const fields = {
      mediaKey,
      mediaKind: stored.media.kind,
      contentType: stored.media.contentType,
      sizeBytes: stored.sizeBytes,
      at,
    };

    if (record.existing == null) {
      return this.db.createProof({ auctionId: input.auctionId, ...fields });
    }

    const updated = await this.db.replaceProof({
      id: record.existing.id,
      expectedSubmittedAt: record.existing.submittedAt,
      ...fields,
    });

    return updated > 0;
  }

  private async deleteQuietly(key: SponsorshipProofKey): Promise<void> {
    try {
      await this.storage.delete(key);
    } catch (error) {
      this.logger.warn(`Failed to delete proof object ${key}: ${String(error)}`);
    }
  }
}
