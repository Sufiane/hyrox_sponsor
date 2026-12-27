import { formatCents, parseDollarsToCents } from './format-cents.ts';

describe('formatCents', () => {
  describe('when the amount is whole dollars', () => {
    it.each([
      [12_000, '$120'],
      [500, '$5'],
      [100_000_000, '$1,000,000'],
    ])('drops the cents for %i', (cents, expected) => {
      expect(formatCents(cents)).toBe(expected);
    });
  });

  describe('when the amount has cents', () => {
    it('shows two decimals', () => {
      expect(formatCents(12_963)).toBe('$129.63');
    });
  });
});

describe('parseDollarsToCents', () => {
  describe('when the text is a valid amount', () => {
    it.each([
      ['120', 12_000],
      ['120.5', 12_050],
      ['120.05', 12_005],
      [' 1,200 ', 120_000],
      ['.5', 50],
    ])('parses %j', (text, expected) => {
      expect(parseDollarsToCents(text)).toBe(expected);
    });
  });

  describe('when the text is not a valid amount', () => {
    it.each(['', 'abc', '1.234', '-5', '1e3', '0', '0.00'])('returns null for %j', (text) => {
      expect(parseDollarsToCents(text)).toBeNull();
    });
  });
});
