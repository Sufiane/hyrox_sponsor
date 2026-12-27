import { derivePhase } from './auction-phase.ts';

describe('derivePhase', () => {
  describe('when the server says CLOSED', () => {
    it.each([-1000, 0, 60_000])('is closed with %i ms remaining', (remaining) => {
      expect(derivePhase('CLOSED', remaining)).toBe('closed');
    });
  });

  describe('when the server says SCHEDULED', () => {
    it.each([-1000, 60_000])('stays scheduled with %i ms to close', (remaining) => {
      expect(derivePhase('SCHEDULED', remaining)).toBe('scheduled');
    });
  });

  describe('when the server says OPEN', () => {
    it('is open while time remains', () => {
      expect(derivePhase('OPEN', 1)).toBe('open');
    });

    it('is closing once the close time passed locally', () => {
      expect(derivePhase('OPEN', 0)).toBe('closing');
      expect(derivePhase('OPEN', -500)).toBe('closing');
    });
  });
});
