export type RecoveryProblem = 'invalid' | 'closed' | 'busy' | 'throttled' | 'retry';

export function recoveryProblem(status: number): RecoveryProblem {
  switch (status) {
    case 400:
    case 401:
      return 'invalid';
    case 410:
      return 'closed';
    case 409:
      return 'busy';
    case 429:
      return 'throttled';
    default:
      return 'retry';
  }
}
