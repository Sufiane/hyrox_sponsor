import { MAX_BIB_LENGTH } from './entry-types.ts';

export type BibCheck = { ok: true; value: string } | { ok: false; error: string };

export function checkBib(value: string): BibCheck {
  const trimmed = value.trim();

  if (trimmed === '') {
    return { ok: false, error: 'Enter the number on your bib or entry confirmation.' };
  }

  if (trimmed.length > MAX_BIB_LENGTH) {
    return { ok: false, error: `Use ${MAX_BIB_LENGTH} characters or fewer.` };
  }

  return { ok: true, value: trimmed };
}
