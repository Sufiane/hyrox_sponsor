import { entryActions } from './entry-next-action.ts';
import type { OwnEntry } from '../results/results-types.ts';

const ENTRY: OwnEntry = {
  raceEntryId: 'e 1',
  raceName: 'Hyrox Berlin',
  raceDate: '2026-10-10T08:00:00.000Z',
  timezone: 'Europe/Berlin',
  division: 'SINGLE_PRO_MEN',
  bibVerificationStatus: 'PENDING',
  resultStatus: null,
};

describe('entryActions', () => {
  describe('when the bib is rejected', () => {
    it('leads with a new upload', () => {
      expect(entryActions({ ...ENTRY, bibVerificationStatus: 'REJECTED' })[0]).toEqual({
        label: 'Upload a new document',
        href: '/account/entries/e%201',
      });
    });
  });

  describe('when the bib is pending', () => {
    it('leads with managing the entry', () => {
      expect(entryActions(ENTRY)).toEqual([{ label: 'Manage entry', href: '/account/entries/e%201' }]);
    });

    describe('when a result already exists', () => {
      it('keeps the edit result action', () => {
        expect(entryActions({ ...ENTRY, resultStatus: 'PENDING' }).map((action) => action.label)).toEqual([
          'Manage entry',
          'Edit result',
        ]);
      });
    });
  });

  describe('when the bib is verified', () => {
    it('offers the result, floor prices and the entry', () => {
      expect(entryActions({ ...ENTRY, bibVerificationStatus: 'VERIFIED' })).toEqual([
        { label: 'Add result', href: '/results/submit/e%201' },
        { label: 'Floor prices', href: '/account/floor-prices?entry=e%201' },
        { label: 'Manage entry', href: '/account/entries/e%201' },
      ]);
    });

    it('says edit result when a result exists', () => {
      expect(entryActions({ ...ENTRY, bibVerificationStatus: 'VERIFIED', resultStatus: 'VERIFIED' })[0].label).toBe(
        'Edit result',
      );
    });
  });
});
