import { checkBib } from './bib-check.ts';

describe('checkBib', () => {
  describe('when the bib is valid', () => {
    it('returns the trimmed value', () => {
      expect(checkBib('  B-1042 ')).toEqual({ ok: true, value: 'B-1042' });
    });

    it('accepts exactly 20 characters', () => {
      expect(checkBib('a'.repeat(20))).toEqual({ ok: true, value: 'a'.repeat(20) });
    });
  });

  describe('when the bib is blank', () => {
    it('asks for the number', () => {
      expect(checkBib('   ')).toEqual({ ok: false, error: 'Enter the number on your bib or entry confirmation.' });
    });
  });

  describe('when the bib is longer than 20 characters', () => {
    it('asks for a shorter value', () => {
      expect(checkBib('a'.repeat(21))).toEqual({ ok: false, error: 'Use 20 characters or fewer.' });
    });
  });
});
