import { render, screen, within } from '@testing-library/svelte';
import ProofList from './ProofList.svelte';
import type { ProofApi } from './proof-api.ts';
import type { OwnProof } from './proof-types.ts';

const NOW = new Date('2026-12-05T12:00:00.000Z');
const FUTURE = '2026-12-07T12:00:00.000Z';
const PAST = '2026-12-04T12:00:00.000Z';

function item(overrides: Partial<OwnProof> = {}): OwnProof {
  return {
    auctionId: 'a1',
    outcome: 'AWAITING_PROOF',
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    proofDeadlineAt: FUTURE,
    processingFeeCents: null,
    refundCents: null,
    proof: null,
    ...overrides,
  };
}

function submission(
  status: 'PENDING' | 'APPROVED' | 'REJECTED',
  rejectionReason: string | null = null,
): OwnProof['proof'] {
  return { status, kind: 'PHOTO', submittedAt: '2026-12-02T10:00:00.000Z', rejectionReason };
}

describe('ProofList', () => {
  const api: ProofApi = { listOwn: vi.fn(), requestUpload: vi.fn(), confirm: vi.fn() };

  function renderList(items: OwnProof[]): void {
    render(ProofList, { items, api, onChanged: vi.fn(), now: NOW });
  }

  describe('when there are no items', () => {
    it('explains there is nothing to upload', () => {
      renderList([]);

      expect(screen.getByText(/no proof is due/i)).toBeInTheDocument();
    });
  });

  describe('when no proof was submitted and the deadline is in the future', () => {
    beforeEach(() => renderList([item()]));

    it('shows zone, race, countdown and the form', () => {
      expect(screen.getByText(/Hyrox London/)).toBeInTheDocument();
      expect(screen.getByText(/2 days 0 hours left/)).toBeInTheDocument();
      expect(screen.getByText('Proof needed')).toBeInTheDocument();
      expect(screen.getByLabelText(/photo or video/i)).toBeInTheDocument();
    });
  });

  describe('when the proof is pending', () => {
    it('shows the badge and the form to replace it', () => {
      renderList([item({ proof: submission('PENDING') })]);

      expect(screen.getByText('Awaiting review')).toBeInTheDocument();
      expect(screen.getByLabelText(/photo or video/i)).toBeInTheDocument();
    });
  });

  describe('when the race has not started', () => {
    beforeEach(() => renderList([item({ raceDate: '2026-12-06T09:00:00.000Z' })]));

    it('shows the opens-at-race-start state and no form', () => {
      expect(screen.getByText(/uploads open at race start/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/photo or video/i)).not.toBeInTheDocument();
    });
  });

  describe('when the proof is rejected before the deadline', () => {
    it('shows the reason and the form', () => {
      renderList([item({ proof: submission('REJECTED', 'Photo is blurry') })]);

      expect(screen.getByText('Rejected')).toBeInTheDocument();
      expect(screen.getByText(/Photo is blurry/)).toBeInTheDocument();
      expect(screen.getByLabelText(/photo or video/i)).toBeInTheDocument();
    });
  });

  describe('when the proof is approved', () => {
    it('shows no form', () => {
      renderList([item({ proof: submission('APPROVED') })]);

      expect(screen.getByText('Approved')).toBeInTheDocument();
      expect(screen.queryByLabelText(/photo or video/i)).not.toBeInTheDocument();
    });
  });

  describe('when the auction expired without a proof', () => {
    beforeEach(() =>
      renderList([
        item({
          outcome: 'FORFEITED_FEE',
          proofDeadlineAt: PAST,
          processingFeeCents: 59,
          refundCents: 941,
        }),
      ]),
    );

    it('shows the refunded badge with the retained fee', () => {
      expect(screen.getByText(/Refunded — \$0\.59 processing fee retained/)).toBeInTheDocument();
      expect(screen.queryByText('Proof needed')).not.toBeInTheDocument();
    });

    it('shows no upload form', () => {
      expect(screen.queryByLabelText(/photo or video/i)).not.toBeInTheDocument();
    });
  });

  describe('when the auction expired without fee data', () => {
    beforeEach(() =>
      renderList([
        item({
          outcome: 'FORFEITED_FEE',
          proofDeadlineAt: PAST,
          processingFeeCents: null,
          refundCents: null,
        }),
      ]),
    );

    it('shows the refunded badge without an amount and no form', () => {
      expect(screen.getByText('Refunded')).toBeInTheDocument();
      expect(screen.queryByLabelText(/photo or video/i)).not.toBeInTheDocument();
    });
  });

  describe('when the deadline has passed', () => {
    it('shows no form', () => {
      renderList([item({ proofDeadlineAt: PAST })]);

      const row = screen.getByRole('listitem');

      expect(within(row).getByText('Deadline passed')).toBeInTheDocument();
      expect(screen.queryByLabelText(/photo or video/i)).not.toBeInTheDocument();
    });
  });
});
