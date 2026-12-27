import type { VerificationView } from './entry-types.ts';

export type StepId = 'race' | 'bib' | 'prices';
export type StepState = 'done' | 'todo' | 'waiting' | 'attention' | 'available';

export interface Step {
  id: StepId;
  title: string;
  statusText: string;
  state: StepState;
  current: boolean;
  href: string | null;
}

function bibStep(verification: VerificationView): Omit<Step, 'current'> {
  const base = { id: 'bib' as const, title: 'Upload your bib or entry confirmation' };

  if (verification.verificationStatus === 'VERIFIED') {
    return { ...base, statusText: 'Done', state: 'done', href: null };
  }

  if (verification.verificationStatus === 'REJECTED') {
    return { ...base, statusText: 'Needs a new document', state: 'attention', href: '#bib-upload' };
  }

  if (verification.hasDocument) {
    return { ...base, statusText: 'In review', state: 'waiting', href: null };
  }

  return { ...base, statusText: 'To do', state: 'todo', href: '#bib-upload' };
}

export function buildSteps(raceEntryId: string, verification: VerificationView): Step[] {
  const bib = bibStep(verification);
  const bibDone = bib.state === 'done';

  return [
    { id: 'race', title: 'Race logged', statusText: 'Done', state: 'done', current: false, href: null },
    { ...bib, current: !bibDone },
    {
      id: 'prices',
      title: 'Set your floor prices',
      statusText: 'Available',
      state: 'available',
      current: bibDone,
      href: `/account/floor-prices?entry=${encodeURIComponent(raceEntryId)}`,
    },
  ];
}

export function entryStatusLabel(verification: VerificationView): 'Verified' | 'Unverified' {
  return verification.verificationStatus === 'VERIFIED' ? 'Verified' : 'Unverified';
}
