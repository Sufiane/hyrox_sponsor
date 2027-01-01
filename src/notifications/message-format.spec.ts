import { ianaTimezone } from '../common/iana-timezone';
import { cents } from '../common/money';
import { formatAmount, formatDateTime, zoneLabel } from './message-format';

describe('zoneLabel', () => {
  describe('when the zone is known', () => {
    it('returns the friendly label', () => {
      expect(zoneLabel('LEFT_PEC')).toBe('left pec');
      expect(zoneLabel('ASS')).toBe('glutes');
    });
  });

  describe('when the zone is unknown', () => {
    it('lowercases and spaces the code', () => {
      expect(zoneLabel('NEW_ZONE')).toBe('new zone');
    });

    it('ignores inherited object keys', () => {
      expect(zoneLabel('constructor')).toBe('constructor');
    });
  });
});

describe('formatAmount', () => {
  it('formats cents as dollars with two decimals', () => {
    expect(formatAmount(cents(941))).toBe('$9.41');
  });
});

describe('formatDateTime', () => {
  it('renders in the given time zone', () => {
    const rendered = formatDateTime(new Date('2026-11-09T18:00:00Z'), ianaTimezone('Europe/London'));

    expect(rendered.replace(/\s/g, ' ')).toBe('November 9, 2026 at 6:00 PM');
  });
});
