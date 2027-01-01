import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AthleteId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { AthleteExportDb, ATHLETE_EXPORT_SELECT } from './athlete-export.db';
import { EXCLUDED_ATHLETE_FIELDS, EXPORTED_ATHLETE_FIELDS } from './athlete-export.mapper';

const FORBIDDEN_KEYS = [
  'passwordHash',
  'tokenHash',
  'refreshTokens',
  'emailVerificationTokens',
  'passwordResetTokens',
  'raisedBy',
  'bidderId',
  'bidder',
];

function collectKeys(value: unknown): string[] {
  if (value === null || typeof value !== 'object') {
    return [];
  }

  return Object.entries(value).flatMap(([key, nested]) => [key, ...collectKeys(nested)]);
}

function athleteRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: 'athlete-1', raceEntries: [], ...overrides };
}

describe('AthleteExportDb', () => {
  const id = 'athlete-1' as AthleteId;
  const docKey = 'race-entries/abc123/11111111-1111-1111-1111-111111111111.pdf';
  const resultKey = 'race-results/abc123/22222222-2222-2222-2222-222222222222.jpg';
  const proofKey = 'sponsorship-proofs/auc1/33333333-3333-3333-3333-333333333333.mp4';
  let prisma: DeepMockProxy<PrismaService>;
  let db: AthleteExportDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new AthleteExportDb(prisma);
  });

  describe('when the athlete exists', () => {
    beforeEach(() => {
      prisma.athlete.findUnique.mockResolvedValue(athleteRow() as never);
    });

    it('reads once by id with the allow-list select', async () => {
      await db.load(id);

      expect(prisma.athlete.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.athlete.findUnique).toHaveBeenCalledWith({ where: { id }, select: ATHLETE_EXPORT_SELECT });
    });

    it('selects no secret, token or bidder identity key anywhere', () => {
      const keys = collectKeys(ATHLETE_EXPORT_SELECT);

      for (const forbidden of FORBIDDEN_KEYS) {
        expect(keys).not.toContain(forbidden);
      }
    });

    it('selects no dispute free text', () => {
      const disputeSelect = ATHLETE_EXPORT_SELECT.raceEntries.select.auctions.select.disputes.select;

      expect(Object.keys(disputeSelect).sort()).toEqual(['createdAt', 'id', 'resolvedAt', 'status']);
    });

    it('selects every exported athlete field', () => {
      for (const field of EXPORTED_ATHLETE_FIELDS) {
        expect(ATHLETE_EXPORT_SELECT).toHaveProperty(field, true);
      }
    });

    it('selects no excluded athlete field', () => {
      for (const field of EXCLUDED_ATHLETE_FIELDS) {
        expect(ATHLETE_EXPORT_SELECT).not.toHaveProperty(field);
      }
    });
  });

  describe('when entries carry storage keys', () => {
    beforeEach(() => {
      prisma.athlete.findUnique.mockResolvedValue(
        athleteRow({
          raceEntries: [
            {
              verificationDocumentKey: docKey,
              raceResult: { proofPhotoKey: resultKey },
              auctions: [{ sponsorshipProof: { mediaKey: proofKey } }, { sponsorshipProof: null }],
            },
            { verificationDocumentKey: null, raceResult: null, auctions: [] },
          ],
        }) as never,
      );
    });

    it('returns every key once', async () => {
      const record = await db.load(id);

      expect(record?.storageKeys).toEqual([docKey, resultKey, proofKey]);
    });
  });

  describe('when a stored key does not match a known pattern', () => {
    it('leaves that key out', async () => {
      prisma.athlete.findUnique.mockResolvedValue(
        athleteRow({
          raceEntries: [{ verificationDocumentKey: 'legacy/unknown.bin', raceResult: null, auctions: [] }],
        }) as never,
      );

      const record = await db.load(id);

      expect(record?.storageKeys).toEqual([]);
    });
  });

  describe('when the athlete is missing', () => {
    it('returns null', async () => {
      prisma.athlete.findUnique.mockResolvedValue(null);

      await expect(db.load(id)).resolves.toBeNull();
    });
  });
});
