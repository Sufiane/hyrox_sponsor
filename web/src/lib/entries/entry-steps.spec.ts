import { buildSteps, entryStatusLabel } from './entry-steps.ts';
import type { VerificationView } from './entry-types.ts';

const BASE: VerificationView = {
  verificationStatus: 'PENDING',
  bibNumber: null,
  hasDocument: false,
  rejectionReason: null,
  submittedAt: null,
  reviewedAt: null,
};

function stepsFor(overrides: Partial<VerificationView>): ReturnType<typeof buildSteps> {
  return buildSteps('entry 1', { ...BASE, ...overrides });
}

describe('buildSteps', () => {
  it('always lists race, bib and floor prices in order', () => {
    expect(stepsFor({}).map((step) => step.id)).toEqual(['race', 'bib', 'prices']);
  });

  it('always marks the race as done', () => {
    expect(stepsFor({})[0]).toMatchObject({ state: 'done', statusText: 'Done', current: false });
  });

  describe('when no document is uploaded', () => {
    it('asks for the document and makes it the current step', () => {
      expect(stepsFor({})[1]).toMatchObject({ state: 'todo', statusText: 'To do', current: true, href: '#bib-upload' });
    });
  });

  describe('when review is pending', () => {
    it('shows the document as in review and still current', () => {
      expect(stepsFor({ hasDocument: true })[1]).toMatchObject({
        state: 'waiting',
        statusText: 'In review',
        current: true,
        href: null,
      });
    });
  });

  describe('when verified', () => {
    it('completes the bib step and moves current to floor prices', () => {
      const steps = stepsFor({ verificationStatus: 'VERIFIED', hasDocument: true });

      expect(steps[1]).toMatchObject({ state: 'done', current: false });
      expect(steps[2]).toMatchObject({ current: true });
    });
  });

  describe('when rejected', () => {
    it('flags the bib step and links to the upload form', () => {
      expect(stepsFor({ verificationStatus: 'REJECTED', hasDocument: true })[1]).toMatchObject({
        state: 'attention',
        statusText: 'Needs a new document',
        current: true,
        href: '#bib-upload',
      });
    });
  });

  describe('floor prices step', () => {
    it('links to floor prices with the entry context and is never done', () => {
      expect(stepsFor({})[2]).toMatchObject({
        state: 'available',
        statusText: 'Available',
        href: '/account/floor-prices?entry=entry%201',
      });
    });
  });
});

describe('entryStatusLabel', () => {
  it('is Unverified while the bib is not verified', () => {
    expect(entryStatusLabel({ ...BASE })).toBe('Unverified');
    expect(entryStatusLabel({ ...BASE, verificationStatus: 'REJECTED' })).toBe('Unverified');
  });

  it('is Verified once the bib is verified', () => {
    expect(entryStatusLabel({ ...BASE, verificationStatus: 'VERIFIED' })).toBe('Verified');
  });
});
