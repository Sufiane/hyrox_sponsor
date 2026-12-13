import { BAN_REASON_STRIKE_LIMIT, shouldBan, STRIKE_BAN_THRESHOLD } from './strike-policy';

describe('strike policy constants', () => {
  it('bans at three strikes with the strike_limit reason', () => {
    expect(STRIKE_BAN_THRESHOLD).toBe(3);
    expect(BAN_REASON_STRIKE_LIMIT).toBe('strike_limit');
  });
});

describe('shouldBan', () => {
  describe('when the active count is below the threshold', () => {
    it.each([0, 2])('returns false for %i', (count) => {
      expect(shouldBan(count)).toBe(false);
    });
  });

  describe('when the active count equals the threshold', () => {
    it('returns true', () => {
      expect(shouldBan(3)).toBe(true);
    });
  });

  describe('when the active count is above the threshold', () => {
    it('returns true', () => {
      expect(shouldBan(4)).toBe(true);
    });
  });
});
