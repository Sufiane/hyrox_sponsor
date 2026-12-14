export type SmokeStatus = 'PASS' | 'FAIL' | 'SKIP';

export type SmokeResult = {
  id: number;
  claim: string;
  status: SmokeStatus;
  note: string | null;
};

export function formatResult(result: SmokeResult): string {
  const line = `[${result.status}] ${result.id}. ${result.claim}`;

  return result.note === null ? line : `${line} - ${result.note}`;
}

function count(results: readonly SmokeResult[], status: SmokeStatus): number {
  return results.filter((result) => result.status === status).length;
}

export function formatSummary(results: readonly SmokeResult[]): string {
  return `pass=${count(results, 'PASS')} fail=${count(results, 'FAIL')} skip=${count(results, 'SKIP')}`;
}

export function exitCodeFor(results: readonly SmokeResult[]): number {
  return count(results, 'FAIL') > 0 ? 1 : 0;
}
