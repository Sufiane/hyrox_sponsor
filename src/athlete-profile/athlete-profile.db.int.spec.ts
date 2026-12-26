import { athleteId, type AthleteId } from '../common/ids';
import { countryCode } from '../common/country-code';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { AthleteProfileDb } from './athlete-profile.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('AthleteProfileDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: AthleteProfileDb;
  let id: AthleteId;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new AthleteProfileDb(prisma);
  });

  beforeEach(async () => {
    await prisma.athlete.deleteMany();
    id = athleteId((await createAthlete(prisma)).id);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the athlete is fresh', () => {
    it('defaults to no country and private', async () => {
      await expect(db.findSettings(id)).resolves.toEqual({ country: null, countryPublic: false });
    });
  });

  describe('when the settings are set and cleared', () => {
    it('round trips both states', async () => {
      await expect(db.updateSettings(id, { country: countryCode('es'), countryPublic: true })).resolves.toEqual({
        country: 'ES',
        countryPublic: true,
      });
      await expect(db.updateSettings(id, { country: null, countryPublic: false })).resolves.toEqual({
        country: null,
        countryPublic: false,
      });
    });
  });

  describe('when the athlete does not exist', () => {
    it('returns null from both calls', async () => {
      const missing = athleteId('missing');

      await expect(db.findSettings(missing)).resolves.toBeNull();
      await expect(db.updateSettings(missing, { country: null, countryPublic: false })).resolves.toBeNull();
    });
  });

  describe('when a write bypasses the service rules', () => {
    it('rejects a malformed country code', async () => {
      await expect(prisma.athlete.update({ where: { id }, data: { country: 'es' } })).rejects.toThrow();
    });

    it('rejects public without a country', async () => {
      await expect(prisma.athlete.update({ where: { id }, data: { countryPublic: true } })).rejects.toThrow();
    });
  });
});
