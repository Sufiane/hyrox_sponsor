const CENTS_PER_DOLLAR = 100;

const FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

export function formatDollars(cents: number): string {
  return FORMATTER.format(Math.floor(cents / CENTS_PER_DOLLAR));
}

export function hasWholeDollars(cents: number): boolean {
  return cents >= CENTS_PER_DOLLAR;
}
