import { PUBLIC_ENTRY_BASE, PUBLIC_RESULT_STATUSES } from './public-entry-where';

describe('public entry visibility', () => {
  describe('PUBLIC_ENTRY_BASE', () => {
    it('requires a verified bib and a non-banned athlete', () => {
      expect(PUBLIC_ENTRY_BASE).toEqual({ verificationStatus: 'VERIFIED', athlete: { isBanned: false } });
    });
  });

  describe('PUBLIC_RESULT_STATUSES', () => {
    it('lists only pending and verified results', () => {
      expect(PUBLIC_RESULT_STATUSES).toEqual(['PENDING', 'VERIFIED']);
    });
  });
});
