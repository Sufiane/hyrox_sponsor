import { render, screen, within } from '@testing-library/svelte';
import EntryStepper from './EntryStepper.svelte';
import { buildSteps } from './entry-steps.ts';
import type { VerificationView } from './entry-types.ts';

const BASE: VerificationView = {
  verificationStatus: 'PENDING',
  bibNumber: null,
  hasDocument: false,
  rejectionReason: null,
  submittedAt: null,
  reviewedAt: null,
};

describe('EntryStepper', () => {
  describe('when the bib document is needed', () => {
    it('lists three steps with text statuses', () => {
      render(EntryStepper, { steps: buildSteps('e1', BASE) });

      const items = within(screen.getByRole('list', { name: 'Entry progress' })).getAllByRole('listitem');

      expect(items).toHaveLength(3);
      expect(items[0]).toHaveTextContent('Race logged');
      expect(items[0]).toHaveTextContent('Done');
      expect(items[1]).toHaveTextContent('To do');
    });

    it('marks the bib step as current', () => {
      render(EntryStepper, { steps: buildSteps('e1', BASE) });

      const current = screen.getAllByRole('listitem').filter((item) => item.getAttribute('aria-current') === 'step');

      expect(current).toHaveLength(1);
      expect(current[0]).toHaveTextContent('Upload your bib or entry confirmation');
    });

    it('links the bib step to the upload form', () => {
      render(EntryStepper, { steps: buildSteps('e1', BASE) });

      expect(screen.getByRole('link', { name: 'Upload your bib or entry confirmation' })).toHaveAttribute(
        'href',
        '#bib-upload',
      );
    });
  });

  describe('when review is pending', () => {
    it('shows in review and no bib link', () => {
      render(EntryStepper, { steps: buildSteps('e1', { ...BASE, hasDocument: true }) });

      expect(screen.getByText('In review')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Upload your bib or entry confirmation' })).toBeNull();
    });
  });

  describe('when verified', () => {
    it('makes floor prices the current step', () => {
      render(EntryStepper, { steps: buildSteps('e1', { ...BASE, verificationStatus: 'VERIFIED', hasDocument: true }) });

      const current = screen.getAllByRole('listitem').filter((item) => item.getAttribute('aria-current') === 'step');

      expect(current[0]).toHaveTextContent('Set your floor prices');
    });
  });

  describe('when rejected', () => {
    it('says a new document is needed', () => {
      render(EntryStepper, { steps: buildSteps('e1', { ...BASE, verificationStatus: 'REJECTED', hasDocument: true }) });

      expect(screen.getByText('Needs a new document')).toBeInTheDocument();
    });
  });
});
