import { toNewBan } from './new-ban';

describe('toNewBan', () => {
  describe('when the strike banned the athlete', () => {
    it('returns the ban time and the active count', () => {
      const bannedAt = new Date('2026-12-13T10:00:00Z');

      expect(toNewBan({ recorded: true, activeCount: 3, newlyBanned: true, bannedAt })).toEqual({
        bannedAt,
        activeCount: 3,
      });
    });
  });

  describe('when the strike did not ban the athlete', () => {
    it('returns null', () => {
      expect(toNewBan({ recorded: true, activeCount: 1, newlyBanned: false, bannedAt: null })).toBeNull();
    });
  });
});
