import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, ForbiddenError, InvalidValueError, NotFoundError } from '../../../common/domain-error';
import type { AthleteId, AuctionId, SponsorshipProofId } from '../../../common/ids';
import {
  PROOF_PHOTO_MAX_BYTES,
  PROOF_PHOTO_UPLOAD_URL_TTL_SECONDS,
  PROOF_VIDEO_MAX_BYTES,
  PROOF_VIDEO_UPLOAD_URL_TTL_SECONDS,
} from '../../../common/proof-media-limits';
import type { SponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import { ImageSanitizer, type SanitizedImage } from '../../../media/image-sanitizer';
import { DocumentStorage } from '../../../storage/document-storage';
import type { ConfirmProofInput, RequestProofUploadInput } from './submit-proof-input';
import { SubmitProofUsecase } from './submit-proof.usecase';
import { SubmitProofUsecaseDb, type ProofSubmissionRecord } from './submit-proof.usecase.db';

const now = new Date('2026-10-03T12:00:00Z');
const athleteId = 'athlete1' as AthleteId;
const auctionId = 'auction1' as AuctionId;
const uploadKey = 'sponsorship-proofs/auction1/11111111-1111-1111-1111-111111111111.jpg';
const oldKey = 'sponsorship-proofs/auction1/22222222-2222-2222-2222-222222222222.png' as SponsorshipProofKey;
const oldSubmittedAt = new Date('2026-10-02T10:00:00Z');
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const mp4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const videoKey = 'sponsorship-proofs/auction1/33333333-3333-3333-3333-333333333333.mp4';
const rawPhoto = Buffer.from('raw-photo');
const clean: SanitizedImage = {
  body: Buffer.from('clean'),
  extension: 'jpg',
  contentType: 'image/jpeg',
  width: 10,
  height: 10,
};
const requestInput: RequestProofUploadInput = { athleteId, auctionId, contentType: 'image/jpeg', sizeBytes: 1_000 };
const confirmInput: ConfirmProofInput = { athleteId, auctionId, key: uploadKey };

const baseRecord: ProofSubmissionRecord = {
  auctionId,
  outcome: 'AWAITING_PROOF',
  proofDeadlineAt: new Date('2026-10-04T00:00:00Z'),
  raceDate: new Date('2026-10-03T08:00:00Z'),
  athleteId,
  athleteIsBanned: false,
  existing: null,
};

function withExisting(status: 'PENDING' | 'REJECTED' | 'APPROVED'): ProofSubmissionRecord {
  return {
    ...baseRecord,
    existing: { id: 'proof1' as SponsorshipProofId, status, mediaKey: oldKey, submittedAt: oldSubmittedAt },
  };
}

describe('SubmitProofUsecase', () => {
  let db: DeepMockProxy<SubmitProofUsecaseDb>;
  let storage: DeepMockProxy<DocumentStorage>;
  let sanitizer: DeepMockProxy<ImageSanitizer>;
  let usecase: SubmitProofUsecase;
  let warn: MockInstance;
  let error: MockInstance;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    db = mockDeep<SubmitProofUsecaseDb>();
    storage = mockDeep<DocumentStorage>();
    sanitizer = mockDeep<ImageSanitizer>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        SubmitProofUsecase,
        { provide: SubmitProofUsecaseDb, useValue: db },
        { provide: DocumentStorage, useValue: storage },
        { provide: ImageSanitizer, useValue: sanitizer },
      ],
    }).compile();
    usecase = moduleRef.get(SubmitProofUsecase);
    db.findForSubmission.mockResolvedValue(baseRecord);
    db.createProof.mockResolvedValue(true);
    db.replaceProof.mockResolvedValue(1);
    storage.delete.mockResolvedValue(undefined);
    storage.copy.mockResolvedValue(undefined);
    storage.head.mockResolvedValue({ sizeBytes: 5_000 });
    storage.readRange.mockResolvedValue(jpeg);
    storage.read.mockResolvedValue(rawPhoto);
    storage.put.mockResolvedValue(undefined);
    sanitizer.sanitize.mockResolvedValue(clean);
    storage.createUploadPost.mockResolvedValue({ url: 'http://upload', fields: { a: 'b' } });
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
    error.mockRestore();
  });

  describe.each([
    ['requestUpload', (): Promise<unknown> => usecase.requestUpload(requestInput)],
    ['execute', (): Promise<unknown> => usecase.execute(confirmInput)],
  ])('eligibility for %s', (_name, run) => {
    describe('when the auction does not exist', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue(null);
      });

      it('rejects with auction_not_found', async () => {
        await expect(run()).rejects.toThrow(new NotFoundError('auction_not_found'));
      });
    });

    describe('when the auction belongs to another athlete', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue({ ...baseRecord, athleteId: 'other' as AthleteId });
      });

      it('rejects with auction_not_found', async () => {
        await expect(run()).rejects.toThrow(new NotFoundError('auction_not_found'));
      });
    });

    describe('when the athlete is banned', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue({ ...baseRecord, athleteIsBanned: true });
      });

      it('rejects with athlete_banned', async () => {
        await expect(run()).rejects.toThrow(new ForbiddenError('athlete_banned'));
      });
    });

    describe('when the outcome is not AWAITING_PROOF', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue({ ...baseRecord, outcome: 'PAYMENT_FAILED' });
      });

      it('rejects with proof_not_awaiting', async () => {
        await expect(run()).rejects.toThrow(new ConflictError('proof_not_awaiting'));
      });
    });

    describe('when the deadline is null', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue({ ...baseRecord, proofDeadlineAt: null });
      });

      it('rejects with proof_not_awaiting and logs an error', async () => {
        await expect(run()).rejects.toThrow(new ConflictError('proof_not_awaiting'));
        expect(error).toHaveBeenCalled();
      });
    });

    describe('when the race has not started', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue({ ...baseRecord, raceDate: new Date('2026-10-03T13:00:00Z') });
      });

      it('rejects with race_not_started', async () => {
        await expect(run()).rejects.toThrow(new ConflictError('race_not_started'));
      });
    });

    describe('when the deadline has passed', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue({ ...baseRecord, proofDeadlineAt: new Date('2026-10-03T11:00:00Z') });
      });

      it('rejects with proof_deadline_passed', async () => {
        await expect(run()).rejects.toThrow(new ConflictError('proof_deadline_passed'));
      });
    });

    describe('when the existing proof is approved', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue(withExisting('APPROVED'));
      });

      it('rejects with proof_already_approved', async () => {
        await expect(run()).rejects.toThrow(new ConflictError('proof_already_approved'));
      });
    });
  });

  describe('requestUpload', () => {
    describe('when the request is valid', () => {
      it('returns a post for a fresh key bound to the declared type and cap', async () => {
        const result = await usecase.requestUpload(requestInput);

        expect(result.key).toMatch(/^sponsorship-proofs\/auction1\/[0-9a-f-]{36}\.jpg$/);
        expect(result).toMatchObject({ url: 'http://upload', fields: { a: 'b' } });
        expect(result.expiresAt).toEqual(new Date(now.getTime() + PROOF_PHOTO_UPLOAD_URL_TTL_SECONDS * 1000));
        expect(storage.createUploadPost).toHaveBeenCalledWith(
          result.key,
          'image/jpeg',
          PROOF_PHOTO_MAX_BYTES,
          PROOF_PHOTO_UPLOAD_URL_TTL_SECONDS,
        );
      });
    });

    describe('when the declared video is valid', () => {
      it('uses the video cap and extension', async () => {
        const result = await usecase.requestUpload({ ...requestInput, contentType: 'video/quicktime', sizeBytes: 5 });

        expect(result.key.endsWith('.mov')).toBe(true);
        expect(storage.createUploadPost).toHaveBeenCalledWith(
          result.key,
          'video/quicktime',
          PROOF_VIDEO_MAX_BYTES,
          PROOF_VIDEO_UPLOAD_URL_TTL_SECONDS,
        );
        expect(result.expiresAt).toEqual(new Date(now.getTime() + PROOF_VIDEO_UPLOAD_URL_TTL_SECONDS * 1000));
      });
    });

    describe('when the declared type is not allowed', () => {
      it('rejects with proof_media_type_unsupported', async () => {
        await expect(usecase.requestUpload({ ...requestInput, contentType: 'application/pdf' })).rejects.toThrow(
          new InvalidValueError('proof_media_type_unsupported'),
        );
      });
    });

    describe('when the declared size is over the cap for the kind', () => {
      it('rejects with proof_media_too_large', async () => {
        await expect(usecase.requestUpload({ ...requestInput, sizeBytes: PROOF_PHOTO_MAX_BYTES + 1 })).rejects.toThrow(
          new InvalidValueError('proof_media_too_large'),
        );
      });
    });

    describe('when the declared size is zero', () => {
      it('rejects with proof_media_too_large', async () => {
        await expect(usecase.requestUpload({ ...requestInput, sizeBytes: 0 })).rejects.toThrow(
          new InvalidValueError('proof_media_too_large'),
        );
      });
    });
  });

  describe('execute', () => {
    describe('when the key does not match the pattern', () => {
      it('rejects with proof_key_invalid', async () => {
        await expect(usecase.execute({ ...confirmInput, key: 'documents/x.jpg' })).rejects.toThrow(
          new InvalidValueError('proof_key_invalid'),
        );
        expect(storage.head).not.toHaveBeenCalled();
      });
    });

    describe('when the key belongs to another auction', () => {
      it('rejects with proof_key_invalid', async () => {
        const key = 'sponsorship-proofs/auction2/11111111-1111-1111-1111-111111111111.jpg';

        await expect(usecase.execute({ ...confirmInput, key })).rejects.toThrow(
          new InvalidValueError('proof_key_invalid'),
        );
        expect(storage.head).not.toHaveBeenCalled();
      });
    });

    describe('when the object was never uploaded', () => {
      beforeEach(() => {
        storage.head.mockResolvedValue(null);
      });

      it('rejects with proof_object_missing', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow(new ConflictError('proof_object_missing'));
      });
    });

    describe('when the object is over the cap for its kind', () => {
      beforeEach(() => {
        storage.head.mockResolvedValue({ sizeBytes: PROOF_PHOTO_MAX_BYTES + 1 });
      });

      it('deletes it and rejects with proof_media_too_large', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow(new InvalidValueError('proof_media_too_large'));
        expect(storage.delete).toHaveBeenCalledWith(uploadKey);
        expect(storage.read).not.toHaveBeenCalled();
      });
    });

    describe('when the object is empty', () => {
      beforeEach(() => {
        storage.head.mockResolvedValue({ sizeBytes: 0 });
      });

      it('deletes it and rejects with proof_media_too_large', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow(new InvalidValueError('proof_media_too_large'));
        expect(storage.delete).toHaveBeenCalledWith(uploadKey);
      });
    });

    describe('when the bytes are not a supported media type', () => {
      beforeEach(() => {
        storage.readRange.mockResolvedValue(Buffer.from('MZ test'));
      });

      it('deletes it and rejects with proof_media_type_unsupported', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow(
          new InvalidValueError('proof_media_type_unsupported'),
        );
        expect(storage.delete).toHaveBeenCalledWith(uploadKey);
      });
    });

    describe('when the bytes are a different type than the key extension', () => {
      beforeEach(() => {
        storage.readRange.mockResolvedValue(png);
      });

      it('deletes it and rejects with proof_media_type_unsupported', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow(
          new InvalidValueError('proof_media_type_unsupported'),
        );
        expect(storage.delete).toHaveBeenCalledWith(uploadKey);
        expect(storage.read).not.toHaveBeenCalled();
      });
    });

    describe('when a video is overwritten after the first check', () => {
      beforeEach(() => {
        storage.readRange.mockResolvedValueOnce(mp4).mockResolvedValueOnce(Buffer.from('MZ test'));
      });

      it('rejects and deletes the copy and the upload', async () => {
        await expect(usecase.execute({ ...confirmInput, key: videoKey })).rejects.toThrow(
          new InvalidValueError('proof_media_type_unsupported'),
        );
        expect(storage.delete).toHaveBeenCalledTimes(2);
        expect(db.createProof).not.toHaveBeenCalled();
      });
    });

    describe('when the key is the live stored key of the existing proof', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue({
          ...withExisting('PENDING'),
          existing: { ...withExisting('PENDING').existing!, mediaKey: uploadKey as SponsorshipProofKey },
        });
      });

      it('rejects with proof_key_invalid and touches nothing', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow(new InvalidValueError('proof_key_invalid'));
        expect(storage.delete).not.toHaveBeenCalled();
        expect(storage.copy).not.toHaveBeenCalled();
        expect(storage.read).not.toHaveBeenCalled();
      });
    });

    describe('when the video copy fails', () => {
      beforeEach(() => {
        storage.readRange.mockResolvedValue(mp4);
        storage.copy.mockRejectedValue(new Error('copy_failed'));
      });

      it('deletes a possibly created copy but keeps the upload key', async () => {
        await expect(usecase.execute({ ...confirmInput, key: videoKey })).rejects.toThrow('copy_failed');
        expect(storage.delete).toHaveBeenCalledTimes(1);
        expect(storage.delete).not.toHaveBeenCalledWith(videoKey);
      });
    });

    describe('when storage operations take time', () => {
      beforeEach(() => {
        storage.put.mockImplementation(async () => {
          vi.setSystemTime(new Date(now.getTime() + 5_000));
        });
      });

      it('stamps submittedAt at write time', async () => {
        const result = await usecase.execute(confirmInput);
        const writtenAt = new Date(now.getTime() + 5_000);

        expect(db.createProof).toHaveBeenCalledWith(expect.objectContaining({ at: writtenAt }));
        expect(result.submittedAt).toEqual(writtenAt);
      });
    });

    describe('when the object is a photo', () => {
      it('stores the re-encoded bytes under a fresh key and drops the upload key', async () => {
        const result = await usecase.execute(confirmInput);
        const storedKey = storage.put.mock.calls[0][0];

        expect(storage.read).toHaveBeenCalledWith(uploadKey, PROOF_PHOTO_MAX_BYTES);
        expect(sanitizer.sanitize).toHaveBeenCalledWith(rawPhoto);
        expect(storage.put).toHaveBeenCalledWith(storedKey, clean.body, 'image/jpeg');
        expect(storedKey).not.toBe(uploadKey);
        expect(storage.copy).not.toHaveBeenCalled();
        expect(db.createProof).toHaveBeenCalledWith({
          auctionId,
          mediaKey: storedKey,
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
          sizeBytes: clean.body.length,
          at: now,
        });
        expect(storage.delete).toHaveBeenCalledWith(uploadKey);
        expect(result).toEqual({ status: 'PENDING', submittedAt: now });
      });
    });

    describe('when the sanitised extension differs from the declared one', () => {
      beforeEach(() => {
        sanitizer.sanitize.mockResolvedValue({ ...clean, extension: 'png', contentType: 'image/png' });
      });

      it('uses the sanitised extension and content type', async () => {
        await usecase.execute(confirmInput);

        expect(storage.put.mock.calls[0][0]).toMatch(/\.png$/);
        expect(db.createProof).toHaveBeenCalledWith(expect.objectContaining({ contentType: 'image/png' }));
      });
    });

    describe('when sanitising fails', () => {
      beforeEach(() => {
        sanitizer.sanitize.mockRejectedValue(new Error('image_invalid'));
      });

      it('deletes the upload key, writes no row and rethrows', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow('image_invalid');
        expect(storage.delete).toHaveBeenCalledWith(uploadKey);
        expect(storage.put).not.toHaveBeenCalled();
        expect(db.createProof).not.toHaveBeenCalled();
      });
    });

    describe('when storing the re-encoded photo fails', () => {
      beforeEach(() => {
        storage.put.mockRejectedValue(new Error('put_failed'));
      });

      it('deletes the upload key and the possibly written key', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow('put_failed');
        expect(storage.delete).toHaveBeenCalledWith(uploadKey);
        expect(storage.delete).toHaveBeenCalledWith(storage.put.mock.calls[0][0]);
        expect(db.createProof).not.toHaveBeenCalled();
      });
    });

    describe('when the object is a video', () => {
      beforeEach(() => {
        storage.readRange.mockResolvedValue(mp4);
      });

      it('copies it and does not read or sanitise', async () => {
        await usecase.execute({ ...confirmInput, key: videoKey });

        expect(storage.copy).toHaveBeenCalledWith(videoKey, storage.copy.mock.calls[0][1]);
        expect(storage.read).not.toHaveBeenCalled();
        expect(sanitizer.sanitize).not.toHaveBeenCalled();
        expect(db.createProof).toHaveBeenCalledWith(expect.objectContaining({ mediaKind: 'VIDEO', sizeBytes: 5_000 }));
      });
    });

    describe('when the proof was created concurrently', () => {
      beforeEach(() => {
        db.createProof.mockResolvedValue(false);
      });

      it('deletes the copy and rejects with proof_state_changed', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow(new ConflictError('proof_state_changed'));
        expect(storage.delete).toHaveBeenCalledWith(storage.put.mock.calls[0][0]);
        expect(storage.delete).not.toHaveBeenCalledWith(uploadKey);
      });
    });

    describe('when a rejected proof exists', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue(withExisting('REJECTED'));
      });

      it('replaces it with a cas on submittedAt and deletes the old key', async () => {
        const result = await usecase.execute(confirmInput);

        expect(db.replaceProof).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'proof1', expectedSubmittedAt: oldSubmittedAt, at: now }),
        );
        expect(storage.delete).toHaveBeenCalledWith(oldKey);
        expect(result).toEqual({ status: 'PENDING', submittedAt: now });
      });
    });

    describe('when the replace loses the cas', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue(withExisting('PENDING'));
        db.replaceProof.mockResolvedValue(0);
      });

      it('deletes the copy, keeps the old key and rejects with proof_state_changed', async () => {
        await expect(usecase.execute(confirmInput)).rejects.toThrow(new ConflictError('proof_state_changed'));
        expect(storage.delete).not.toHaveBeenCalledWith(oldKey);
        expect(storage.delete).not.toHaveBeenCalledWith(uploadKey);
        expect(storage.delete).toHaveBeenCalledWith(storage.put.mock.calls[0][0]);
      });
    });

    describe('when deleting the old key fails', () => {
      beforeEach(() => {
        db.findForSubmission.mockResolvedValue(withExisting('PENDING'));
        storage.delete.mockRejectedValue(new Error('down'));
      });

      it('still succeeds and warns', async () => {
        await expect(usecase.execute(confirmInput)).resolves.toEqual({ status: 'PENDING', submittedAt: now });
        expect(warn).toHaveBeenCalled();
      });
    });
  });
});
