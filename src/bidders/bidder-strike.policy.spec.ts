import { describe, expect, it } from 'vitest';
import { decideBan, isBidderBanned, strikeCutoff, type BanPolicy } from './bidder-strike.policy';

const POLICY: BanPolicy = { tempBanThreshold: 3, permanentBanThreshold: 5, tempBanDays: 14, expiryDays: 180 };
const NOW = new Date('2027-03-01T12:00:00.000Z');
const CLEAN = { bannedAt: null, banExpiresAt: null };
const DAY_MS = 86_400_000;

describe('isBidderBanned', () => {
  describe('when never banned', () => {
    it('is false', () => {
      expect(isBidderBanned(CLEAN, NOW)).toBe(false);
    });
  });

  describe('when a temporary ban has not expired', () => {
    it('is true', () => {
      expect(isBidderBanned({ bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() + DAY_MS) }, NOW)).toBe(true);
    });
  });

  describe('when a temporary ban has expired', () => {
    it('is false', () => {
      expect(isBidderBanned({ bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(false);
    });
  });

  describe('when the ban is permanent', () => {
    it('is true', () => {
      expect(isBidderBanned({ bannedAt: NOW, banExpiresAt: null }, NOW)).toBe(true);
    });
  });
});

describe('strikeCutoff', () => {
  it('is expiryDays before now', () => {
    expect(strikeCutoff(NOW, POLICY).getTime()).toBe(NOW.getTime() - 180 * DAY_MS);
  });
});

describe('decideBan', () => {
  describe('when below the temporary threshold', () => {
    it('does nothing', () => {
      expect(decideBan(2, CLEAN, NOW, POLICY)).toEqual({ kind: 'none' });
    });
  });

  describe('when at the temporary threshold and not banned', () => {
    it('bans temporarily for tempBanDays', () => {
      expect(decideBan(3, CLEAN, NOW, POLICY)).toEqual({
        kind: 'temporary',
        expiresAt: new Date(NOW.getTime() + 14 * DAY_MS),
      });
    });
  });

  describe('when at the temporary threshold and a temporary ban is active', () => {
    it('does nothing', () => {
      const active = { bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() + DAY_MS) };

      expect(decideBan(4, active, NOW, POLICY)).toEqual({ kind: 'none' });
    });
  });

  describe('when at the temporary threshold and the earlier ban has expired', () => {
    it('bans temporarily again', () => {
      const expired = { bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() - 1) };

      expect(decideBan(4, expired, NOW, POLICY).kind).toBe('temporary');
    });
  });

  describe('when at the permanent threshold', () => {
    it('bans permanently, even over an active temporary ban', () => {
      const active = { bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() + DAY_MS) };

      expect(decideBan(5, active, NOW, POLICY)).toEqual({ kind: 'permanent' });
    });
  });

  describe('when already permanently banned', () => {
    it('does nothing', () => {
      expect(decideBan(9, { bannedAt: NOW, banExpiresAt: null }, NOW, POLICY)).toEqual({ kind: 'none' });
    });
  });
});
