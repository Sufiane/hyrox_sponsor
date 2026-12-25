import { RaceDivision } from '@prisma/client';
import { RACE_DIVISIONS } from '@hyrox-sponsor/shared/athlete-search';

describe('RACE_DIVISIONS contract', () => {
  describe('when compared with the Prisma RaceDivision enum', () => {
    it('has the same values', () => {
      expect([...RACE_DIVISIONS].sort()).toEqual(Object.keys(RaceDivision).sort());
    });
  });
});
