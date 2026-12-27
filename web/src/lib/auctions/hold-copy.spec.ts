import { FALLBACK_CONSENT_LABEL, holdDisclosure, leadingNotice, outbidNotice } from './hold-copy.ts';

describe('holdDisclosure', () => {
  const disclosure = holdDisclosure(13_050);
  const text = [disclosure.heading, ...disclosure.lines].join(' ');

  it('states it is a hold and not a charge in the heading', () => {
    expect(disclosure.heading).toMatch(/hold/i);
    expect(disclosure.heading).toMatch(/not a charge/i);
    expect(disclosure.heading).not.toMatch(/charged/i);
  });

  it('includes the formatted amount', () => {
    expect(text).toContain('$130.50');
  });

  it('says the hold is released when outbid', () => {
    expect(text).toMatch(/released/i);
  });

  it('says the card is charged only if still the high bidder at close', () => {
    expect(text).toMatch(/still the high bidder when the auction closes/);
  });

  it('mentions escrow', () => {
    expect(text).toMatch(/escrow/);
  });
});

describe('outbidNotice', () => {
  it('names the hold amount being released', () => {
    expect(outbidNotice(12_000)).toBe('You were outbid. Your hold of $120 is being released.');
  });
});

describe('leadingNotice', () => {
  it('says hold, not charge, with the amount', () => {
    expect(leadingNotice(12_000)).toBe('You are the high bidder at $120. Your card has a hold, not a charge.');
  });
});

describe('FALLBACK_CONSENT_LABEL', () => {
  it('mentions the next highest bidder', () => {
    expect(FALLBACK_CONSENT_LABEL).toMatch(/next highest bidder/);
  });
});
