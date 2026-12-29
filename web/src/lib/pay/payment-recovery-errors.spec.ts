import { recoveryProblem } from './payment-recovery-errors.ts';

describe('recoveryProblem', () => {
  it.each([
    [401, 'invalid'],
    [400, 'invalid'],
    [410, 'closed'],
    [409, 'busy'],
    [429, 'throttled'],
    [502, 'retry'],
    [500, 'retry'],
  ] as const)('maps status %i to %s', (status, problem) => {
    expect(recoveryProblem(status)).toBe(problem);
  });

  describe('when the status is unknown', () => {
    it('falls back to retry', () => {
      expect(recoveryProblem(418)).toBe('retry');
    });
  });
});
