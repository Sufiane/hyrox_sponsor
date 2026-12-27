const WHOLE_FORMAT = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const CENTS_FORMAT = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const DOLLARS_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$|^\.(\d{1,2})$/;

export function formatCents(cents: number): string {
  return cents % 100 === 0 ? WHOLE_FORMAT.format(cents / 100) : CENTS_FORMAT.format(cents / 100);
}

export function parseDollarsToCents(text: string): number | null {
  const match = DOLLARS_PATTERN.exec(text.replace(/[\s,]/g, ''));

  if (match == null) {
    return null;
  }

  const dollars = Number(match[1] ?? '0');
  const centsText = (match[2] ?? match[3] ?? '').padEnd(2, '0');
  const cents = dollars * 100 + Number(centsText === '' ? '0' : centsText);

  if (cents <= 0 || !Number.isSafeInteger(cents)) {
    return null;
  }

  return cents;
}
