import { render, screen } from '@testing-library/svelte';
import { proofFixture } from './portal-fixtures.ts';
import ProofStatus from './ProofStatus.svelte';

describe('ProofStatus', () => {
  describe('when no proof was submitted', () => {
    beforeEach(() => {
      render(ProofStatus, {
        props: {
          proof: proofFixture({
            state: 'none',
            submittedAt: null,
            reviewedAt: null,
            mediaKind: null,
            deadlineAt: '2999-01-10T12:00:00.000Z',
          }),
        },
      });
    });

    it('says it is waiting and shows the deadline', () => {
      expect(screen.getByText('Waiting for proof')).toBeInTheDocument();
      expect(screen.getByText(/Due by 10 Jan, 12:00 UTC/)).toBeInTheDocument();
    });
  });

  describe('when no proof was submitted and the bidder was refunded', () => {
    beforeEach(() => {
      render(ProofStatus, {
        props: {
          proof: proofFixture({
            state: 'none',
            submittedAt: null,
            reviewedAt: null,
            mediaKind: null,
            deadlineAt: '2999-01-10T12:00:00.000Z',
          }),
          standing: 'refunded',
        },
      });
    });

    it('says no proof was submitted instead of waiting', () => {
      expect(screen.getByText('No proof submitted')).toBeInTheDocument();
      expect(screen.getByText(/you were refunded/)).toBeInTheDocument();
      expect(screen.queryByText('Waiting for proof')).not.toBeInTheDocument();
      expect(screen.queryByText(/Due by/)).not.toBeInTheDocument();
    });
  });

  describe('when the proof is pending', () => {
    it('says it is under review', () => {
      render(ProofStatus, { props: { proof: proofFixture({ state: 'pending', reviewedAt: null }) } });

      expect(screen.getByText('Proof under review')).toBeInTheDocument();
      expect(screen.getByText(/Received on 3 Jan 2999 \(photo\)/)).toBeInTheDocument();
    });
  });

  describe('when the proof is approved', () => {
    it('shows the review date', () => {
      render(ProofStatus, { props: { proof: proofFixture() } });

      expect(screen.getByText('Proof approved')).toBeInTheDocument();
      expect(screen.getByText('Approved on 4 Jan 2999.')).toBeInTheDocument();
    });
  });

  describe('when the proof is rejected', () => {
    it('says the athlete is resubmitting', () => {
      render(ProofStatus, { props: { proof: proofFixture({ state: 'rejected' }) } });

      expect(screen.getByText('The proof was not accepted. The athlete is resubmitting.')).toBeInTheDocument();
    });

    it('does not claim it was received', () => {
      render(ProofStatus, { props: { proof: proofFixture({ state: 'rejected' }) } });

      expect(screen.queryByText(/Received on/)).not.toBeInTheDocument();
      expect(screen.getByText('Rejected on 4 Jan 2999.')).toBeInTheDocument();
    });
  });

  it('shows no media', () => {
    render(ProofStatus, { props: { proof: proofFixture() } });

    expect(document.querySelector('img, video')).toBeNull();
  });
});
