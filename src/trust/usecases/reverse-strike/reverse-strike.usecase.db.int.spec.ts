import { athleteId as toAthleteId, staffId, strikeId, type AthleteId, type StrikeId } from '../../../common/ids';
import { STRIKE_REASON } from '../../../common/strike-reason';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ReverseStrikeUsecaseDb, type ReverseOutcome } from './reverse-strike.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const reviewer = staffId('staff-1');

describe.skipIf(!reachable)('ReverseStrikeUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: ReverseStrikeUsecaseDb;
  let athleteId: AthleteId;

  async function seedStrikes(count: number): Promise<StrikeId[]> {
    const ids: StrikeId[] = [];

    for (let i = 0; i < count; i += 1) {
      const strike = await prisma.strike.create({
        data: { athleteId, reason: STRIKE_REASON.PROOF_MISSED_DEADLINE },
      });

      ids.push(strikeId(strike.id));
    }

    await prisma.athlete.update({ where: { id: athleteId }, data: { strikeCount: count } });

    return ids;
  }

  async function ban(reason: string | null): Promise<void> {
    await prisma.athlete.update({
      where: { id: athleteId },
      data: { isBanned: true, bannedAt: new Date('2026-12-01T00:00:00Z'), banReason: reason },
    });
  }

  function reverse(id: StrikeId): Promise<ReverseOutcome> {
    return db.reverse({ strikeId: id, staffId: reviewer, at: new Date('2026-12-10T00:00:00Z') });
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new ReverseStrikeUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.strike.deleteMany();
    await prisma.athlete.deleteMany();

    athleteId = toAthleteId((await createAthlete(prisma)).id);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the strike does not exist', () => {
    it('reports not found', async () => {
      await expect(reverse(strikeId('missing'))).resolves.toEqual({ status: 'not_found' });
    });
  });

  describe('when the strike is active', () => {
    it('marks it reversed, records the staff id and rolls up the count', async () => {
      const [first] = await seedStrikes(2);

      await expect(reverse(first)).resolves.toEqual({ status: 'reversed', activeCount: 1, unbanned: false });

      await expect(prisma.strike.findUniqueOrThrow({ where: { id: first } })).resolves.toMatchObject({
        excludedFromCount: true,
        reversedBy: 'staff-1',
        reversedAt: new Date('2026-12-10T00:00:00Z'),
      });
      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        strikeCount: 1,
        isBanned: false,
      });
    });
  });

  describe('when the strike is already reversed', () => {
    it('reports already reversed and leaves the count alone', async () => {
      const [first] = await seedStrikes(2);

      await reverse(first);

      await expect(reverse(first)).resolves.toEqual({ status: 'already_reversed' });
      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        strikeCount: 1,
      });
    });
  });

  describe('when the same strike is reversed concurrently', () => {
    it('lets exactly one reversal win', async () => {
      const [first] = await seedStrikes(3);
      await ban('strike_limit');

      const outcomes = await Promise.all([reverse(first), reverse(first), reverse(first)]);

      expect(outcomes.filter((outcome) => outcome.status === 'reversed')).toHaveLength(1);
      expect(outcomes.filter((outcome) => outcome.status === 'already_reversed')).toHaveLength(2);
      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        strikeCount: 2,
        isBanned: false,
      });
    });
  });

  describe('when two different strikes are reversed concurrently', () => {
    it('serialises on the athlete lock so the final count is exact', async () => {
      const [first, second] = await seedStrikes(4);
      await ban('strike_limit');

      await Promise.all([reverse(first), reverse(second)]);

      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        strikeCount: 2,
        isBanned: false,
        banReason: null,
        bannedAt: null,
      });
    });
  });

  describe('when the athlete lock is held by another transaction', () => {
    it('waits for it before reversing', async () => {
      const [first] = await seedStrikes(3);
      let release: () => void = () => undefined;
      let locked: () => void = () => undefined;
      const lockTaken = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      const holder = prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "athletes" WHERE "id" = ${athleteId} FOR UPDATE`;
        locked();
        await hold;
      });

      await lockTaken;

      let settled = false;
      const pending = reverse(first).then((outcome) => {
        settled = true;

        return outcome;
      });

      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);

      release();
      await holder;

      await expect(pending).resolves.toMatchObject({ status: 'reversed' });
    });
  });

  describe('when the athlete is banned for strike_limit', () => {
    describe('when the count drops below the threshold', () => {
      it('lifts the ban', async () => {
        const [first] = await seedStrikes(3);
        await ban('strike_limit');

        await expect(reverse(first)).resolves.toEqual({ status: 'reversed', activeCount: 2, unbanned: true });

        await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
          isBanned: false,
          bannedAt: null,
          banReason: null,
        });
      });
    });

    describe('when the count stays at or above the threshold', () => {
      it('keeps the ban', async () => {
        const [first] = await seedStrikes(4);
        await ban('strike_limit');

        await expect(reverse(first)).resolves.toEqual({ status: 'reversed', activeCount: 3, unbanned: false });

        await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
          isBanned: true,
          banReason: 'strike_limit',
        });
      });
    });
  });

  describe('when the athlete is banned for another reason', () => {
    it('keeps the ban even below the threshold', async () => {
      const [first] = await seedStrikes(3);
      await ban('manual');

      await expect(reverse(first)).resolves.toEqual({ status: 'reversed', activeCount: 2, unbanned: false });

      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        isBanned: true,
        banReason: 'manual',
      });
    });
  });

  describe('when the athlete is banned with no recorded reason', () => {
    it('keeps the ban', async () => {
      const [first] = await seedStrikes(3);
      await ban(null);

      await expect(reverse(first)).resolves.toMatchObject({ unbanned: false });

      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        isBanned: true,
      });
    });
  });
});
