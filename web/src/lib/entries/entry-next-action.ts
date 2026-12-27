import type { OwnEntry } from '../results/results-types.ts';

export interface EntryAction {
  label: string;
  href: string;
}

export function entryActions(entry: OwnEntry): EntryAction[] {
  const id = encodeURIComponent(entry.raceEntryId);
  const detail = { label: 'Manage entry', href: `/account/entries/${id}` };
  const result = {
    label: entry.resultStatus == null ? 'Add result' : 'Edit result',
    href: `/results/submit/${id}`,
  };

  if (entry.bibVerificationStatus === 'VERIFIED') {
    return [result, { label: 'Floor prices', href: `/account/floor-prices?entry=${id}` }, detail];
  }

  const lead =
    entry.bibVerificationStatus === 'REJECTED' ? { label: 'Upload a new document', href: detail.href } : detail;

  return entry.resultStatus == null ? [lead] : [lead, result];
}
