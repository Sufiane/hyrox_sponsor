import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, InvalidValueError, NotFoundError } from '../../../common/domain-error';
import type { AuctionId, StaffId } from '../../../common/ids';
import type { SponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import type { ReviewProofInput } from './review-proof-input';
import { ReviewProofNotifier } from './review-proof-notifier';
import { ReviewProofUsecase } from './review-proof.usecase';
import { ReviewProofUsecaseDb, type ProofReviewState } from './review-proof.usecase.db';

const now = new Date('2026-10-03T12:00:00Z');
const key = 'sponsorship-proofs/auction1/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg' as SponsorshipProofKey;
const otherKey = 'sponsorship-proofs/auction1/1b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg' as SponsorshipProofKey;
const base: ReviewProofInput = {
  auctionId: 'auction1' as AuctionId,
  decision: 'APPROVE',
  reviewerId: 'staff-1' as StaffId,
  reviewedMediaKey: key,
  reason: null,
};
const reject: ReviewProofInput = { ...base, decision: 'REJECT', reason: '  blurry  ' };

function state(overrides: Partial<ProofReviewState> = {}): ProofReviewState {
  return { outcome: 'AWAITING_PROOF', proof: { status: 'PENDING', mediaKey: key }, ...overrides };
}

describe('ReviewProofUsecase', () => {
  let db: DeepMockProxy<ReviewProofUsecaseDb>;
  let notifier: DeepMockProxy<ReviewProofNotifier>;
  let usecase: ReviewProofUsecase;
  let warn: MockInstance;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<ReviewProofUsecaseDb>();
    notifier = mockDeep<ReviewProofNotifier>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReviewProofUsecase,
        { provide: ReviewProofUsecaseDb, useValue: db },
        { provide: ReviewProofNotifier, useValue: notifier },
      ],
    }).compile();
    usecase = moduleRef.get(ReviewProofUsecase);
    db.approve.mockResolvedValue(true);
    db.reject.mockResolvedValue(1);
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
  });

  describe('when approving a pending proof with the matching media', () => {
    it('approves it', async () => {
      await usecase.execute(base);

      expect(db.approve).toHaveBeenCalledWith({
        auctionId: base.auctionId,
        reviewedMediaKey: key,
        reviewerId: base.reviewerId,
        at: now,
      });
    });

    it('does not reject', async () => {
      await usecase.execute(base);

      expect(db.reject).not.toHaveBeenCalled();
    });
  });

  describe('when rejecting with a reason', () => {
    it('rejects with the trimmed reason', async () => {
      await usecase.execute(reject);

      expect(db.reject).toHaveBeenCalledWith({
        auctionId: base.auctionId,
        reviewedMediaKey: key,
        reviewerId: base.reviewerId,
        reason: 'blurry',
        at: now,
      });
    });

    it('does not approve', async () => {
      await usecase.execute(reject);

      expect(db.approve).not.toHaveBeenCalled();
    });
  });

  describe('when the review is applied', () => {
    describe('when approved', () => {
      it('notifies the approval', async () => {
        await usecase.execute(base);

        expect(notifier.notify).toHaveBeenCalledWith({
          auctionId: base.auctionId,
          decision: 'APPROVE',
          reason: '',
          reviewedAt: now,
        });
      });
    });

    describe('when rejected', () => {
      it('notifies the rejection with the trimmed reason', async () => {
        await usecase.execute(reject);

        expect(notifier.notify).toHaveBeenCalledWith({
          auctionId: base.auctionId,
          decision: 'REJECT',
          reason: 'blurry',
          reviewedAt: now,
        });
      });
    });
  });

  describe('when the review loses a race', () => {
    it('sends nothing', async () => {
      db.approve.mockResolvedValue(false);
      db.findState.mockResolvedValue(null);

      await expect(usecase.execute(base)).rejects.toThrow(NotFoundError);
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  describe('when rejecting with a blank reason', () => {
    it.each([null, '', '   '])('throws rejection_reason_required for %j', async (reason) => {
      await expect(usecase.execute({ ...reject, reason })).rejects.toThrow(
        new InvalidValueError('rejection_reason_required'),
      );
      expect(db.reject).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ['approving', base, (): void => void db.approve.mockResolvedValue(false)],
    ['rejecting', reject, (): void => void db.reject.mockResolvedValue(0)],
  ])('when %s misses', (_label, input, miss) => {
    beforeEach(() => {
      miss();
    });

    describe('when the auction does not exist', () => {
      it('throws proof_not_found', async () => {
        db.findState.mockResolvedValue(null);

        await expect(usecase.execute(input)).rejects.toThrow(new NotFoundError('proof_not_found'));
        expect(warn).toHaveBeenCalled();
      });
    });

    describe('when the auction has no proof', () => {
      it('throws proof_not_found', async () => {
        db.findState.mockResolvedValue(state({ proof: null }));

        await expect(usecase.execute(input)).rejects.toThrow(new NotFoundError('proof_not_found'));
      });
    });

    describe('when the proof is not pending', () => {
      it('throws proof_not_pending', async () => {
        db.findState.mockResolvedValue(
          state({ outcome: 'PROOF_APPROVED', proof: { status: 'APPROVED', mediaKey: key } }),
        );

        await expect(usecase.execute(input)).rejects.toThrow(new ConflictError('proof_not_pending'));
        expect(warn).toHaveBeenCalled();
      });
    });

    describe('when the auction is no longer awaiting proof', () => {
      it('throws proof_not_awaiting', async () => {
        db.findState.mockResolvedValue(state({ outcome: 'DISPUTED' }));

        await expect(usecase.execute(input)).rejects.toThrow(new ConflictError('proof_not_awaiting'));
        expect(warn).toHaveBeenCalled();
      });
    });

    describe('when the media changed since it was reviewed', () => {
      it('throws proof_media_changed', async () => {
        db.findState.mockResolvedValue(state({ proof: { status: 'PENDING', mediaKey: otherKey } }));

        await expect(usecase.execute(input)).rejects.toThrow(new ConflictError('proof_media_changed'));
        expect(warn).toHaveBeenCalled();
      });
    });

    describe('when the state matches the review but the update still missed', () => {
      it('throws proof_review_conflict', async () => {
        db.findState.mockResolvedValue(state());

        await expect(usecase.execute(input)).rejects.toThrow(new ConflictError('proof_review_conflict'));
        expect(warn).toHaveBeenCalled();
      });
    });
  });
});
