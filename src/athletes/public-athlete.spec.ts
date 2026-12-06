import { toPublicAthlete } from './public-athlete';
import type { AthleteRecord } from './athlete.service';

function recordWith(overrides: Partial<AthleteRecord>): AthleteRecord {
  const base = {
    id: 'athlete-1',
    name: 'Jamie Lee',
    email: 'jamie@example.com',
    isAdult: true,
    emailVerifiedAt: null,
    passwordHash: '$argon2id$x',
    trustScore: 50,
    isBanned: false,
    stripeConnectAccountId: 'acct_1',
  };

  return { ...base, ...overrides } as AthleteRecord;
}

describe('toPublicAthlete', () => {
  describe('when the record carries private fields', () => {
    it('returns only id, name, email, isAdult and emailVerified', () => {
      const record = recordWith({ emailVerifiedAt: new Date('2026-12-06T12:00:00Z') });

      expect(Object.keys(toPublicAthlete(record)).sort()).toEqual(['email', 'emailVerified', 'id', 'isAdult', 'name']);
    });
  });

  describe('when emailVerifiedAt is set', () => {
    it('reports emailVerified as true', () => {
      const record = recordWith({ emailVerifiedAt: new Date('2026-12-06T12:00:00Z') });

      expect(toPublicAthlete(record).emailVerified).toBe(true);
    });
  });

  describe('when emailVerifiedAt is null', () => {
    it('reports emailVerified as false', () => {
      const record = recordWith({ emailVerifiedAt: null });

      expect(toPublicAthlete(record).emailVerified).toBe(false);
    });
  });
});
