import { render, screen } from '@testing-library/svelte';
import VerificationStatusCard from './VerificationStatusCard.svelte';
import type { VerificationView } from './entry-types.ts';

const BASE: VerificationView = {
  verificationStatus: 'PENDING',
  bibNumber: null,
  hasDocument: false,
  rejectionReason: null,
  submittedAt: null,
  reviewedAt: null,
};

describe('VerificationStatusCard', () => {
  describe('when no document is uploaded', () => {
    it('asks for a document', () => {
      render(VerificationStatusCard, { verification: BASE });

      expect(screen.getByText('Document needed')).toBeInTheDocument();
      expect(screen.getByText(/Upload a photo or PDF/)).toBeInTheDocument();
    });
  });

  describe('when review is pending', () => {
    it('shows submitted with the date and bib number', () => {
      render(VerificationStatusCard, {
        verification: { ...BASE, hasDocument: true, bibNumber: 'B-7', submittedAt: '2026-12-27T10:00:00.000Z' },
      });

      expect(screen.getByText('Submitted, awaiting review')).toBeInTheDocument();
      expect(screen.getByText(/December 2026/)).toBeInTheDocument();
      expect(screen.getByText('Bib number: B-7')).toBeInTheDocument();
    });
  });

  describe('when verified', () => {
    it('shows verified', () => {
      render(VerificationStatusCard, {
        verification: {
          ...BASE,
          verificationStatus: 'VERIFIED',
          hasDocument: true,
          reviewedAt: '2026-12-28T10:00:00.000Z',
        },
      });

      expect(screen.getByText('Verified')).toBeInTheDocument();
      expect(screen.getByText(/Your entry is verified/)).toBeInTheDocument();
    });
  });

  describe('when rejected', () => {
    it('shows the reason and says to upload again', () => {
      render(VerificationStatusCard, {
        verification: {
          ...BASE,
          verificationStatus: 'REJECTED',
          hasDocument: true,
          rejectionReason: 'Bib not readable',
        },
      });

      expect(screen.getByText('Rejected')).toBeInTheDocument();
      expect(screen.getByText(/Bib not readable/)).toBeInTheDocument();
      expect(screen.getByText(/Upload a new document below/)).toBeInTheDocument();
    });
  });

  describe('when rejected with a review date', () => {
    it('separates the date from the sentence', () => {
      render(VerificationStatusCard, {
        verification: {
          ...BASE,
          verificationStatus: 'REJECTED',
          hasDocument: true,
          reviewedAt: '2026-12-28T10:00:00.000Z',
        },
      });

      expect(screen.getByText(/Staff could not accept your document on /)).toBeInTheDocument();
    });
  });

  describe('when focus is requested', () => {
    it('focuses the heading', () => {
      const { component } = render(VerificationStatusCard, { verification: BASE });

      component.focus();

      expect(screen.getByRole('heading', { name: 'Bib check' })).toHaveFocus();
    });
  });
});
