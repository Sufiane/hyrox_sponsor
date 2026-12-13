import { formatDollars, hasWholeDollars } from './format-dollars.ts';

describe('formatDollars', () => {
  it.each([
    [0, '$0'],
    [100_000, '$1,000'],
    [1_250_000, '$12,500'],
    [123_456, '$1,234'],
  ])('formats %i cents as %s (non-multiples of 100 round down)', (cents, expected) => {
    expect(formatDollars(cents)).toBe(expected);
  });
});

describe('hasWholeDollars', () => {
  it.each([
    [0, false],
    [-5, false],
    [1, false],
    [99, false],
    [100, true],
    [1_250_000, true],
  ])('returns the answer for %i cents', (cents, expected) => {
    expect(hasWholeDollars(cents)).toBe(expected);
  });
});
