import type { PrismaService } from '../../../prisma/prisma.service';
import type { Notifier, OutboundMessage } from '../../../notifications/notifier';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import type { BidderRecoveryConfig } from '../../bidder-recovery.config';
import { BidderRecoveryTokenService } from '../../bidder-recovery-token.service';
import { RequestBidderRecoveryUsecase } from './request-bidder-recovery.usecase';
import { RequestBidderRecoveryUsecaseDb } from './request-bidder-recovery.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const TTL_SECONDS = 900;

describe.skipIf(!reachable)('RequestBidderRecoveryUsecase (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let tokens: BidderRecoveryTokenService;
  let sent: OutboundMessage[];
  let usecase: RequestBidderRecoveryUsecase;

  async function createBidder(email: string, withCard: boolean): Promise<string> {
    const bidder = await prisma.bidder.create({ data: { email } });

    if (withCard) {
      await prisma.$executeRaw`
        UPDATE "bidders"
        SET "default_payment_method_id" = 'pm_1', "card_brand" = 'visa', "card_last4" = '4242'
        WHERE "id" = ${bidder.id}`;
    }

    return bidder.id;
  }

  async function backdate(bidderId: string, seconds: number): Promise<void> {
    await prisma.$executeRaw`
      UPDATE "bidder_recovery_tokens"
      SET "created_at" = "created_at" - make_interval(secs => ${seconds}::double precision)
      WHERE "bidder_id" = ${bidderId}`;
  }

  function tokenFromLink(message: OutboundMessage): string {
    const match = /token=([A-Za-z0-9_-]{43})/.exec(message.text);

    return match === null ? '' : match[1];
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    tokens = new BidderRecoveryTokenService();
  });

  beforeEach(() => {
    sent = [];
    const notifier = {
      send: async (message: OutboundMessage): Promise<void> => {
        sent.push(message);
      },
    } as Notifier;
    const config = { ttlSeconds: TTL_SECONDS, webBaseUrl: 'https://app.example.com' } as BidderRecoveryConfig;

    usecase = new RequestBidderRecoveryUsecase(new RequestBidderRecoveryUsecaseDb(prisma), tokens, config, notifier);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when a bidder with a card asks', () => {
    const email = 'carded@example.com';
    let bidderId: string;

    beforeAll(async () => {
      bidderId = await createBidder(email, true);
    });

    it('stores one token whose hash matches the emailed link and which expires after the ttl', async () => {
      const before = Date.now();

      await usecase.execute({ email: 'Carded@Example.com' });

      const rows = await prisma.bidderRecoveryToken.findMany({ where: { bidderId } });
      expect(rows).toHaveLength(1);
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe(email);
      expect(rows[0].tokenHash).toBe(tokens.hash(tokenFromLink(sent[0])));
      expect(sent[0].idempotencyKey).toBe(`bidder-recovery:${rows[0].id}`);
      expect(rows[0].usedAt).toBeNull();
      expect(Math.abs(rows[0].expiresAt.getTime() - (before + TTL_SECONDS * 1000))).toBeLessThan(5_000);
    });

    describe('and asks again inside 60 seconds', () => {
      it('keeps one row and sends nothing more', async () => {
        await usecase.execute({ email });

        const rows = await prisma.bidderRecoveryToken.findMany({ where: { bidderId } });
        expect(rows).toHaveLength(1);
        expect(sent).toHaveLength(0);
      });
    });

    describe('and asks again after the cooldown', () => {
      beforeAll(async () => {
        await backdate(bidderId, 120);
      });

      it('supersedes the first row and issues a second unused one', async () => {
        await usecase.execute({ email });

        const rows = await prisma.bidderRecoveryToken.findMany({ where: { bidderId }, orderBy: { createdAt: 'asc' } });
        expect(rows).toHaveLength(2);
        expect(rows[0].usedAt).not.toBeNull();
        expect(rows[1].usedAt).toBeNull();
        expect(sent).toHaveLength(1);
      });
    });
  });

  describe('when the bidder already got 5 tokens in the last hour', () => {
    const email = 'capped@example.com';
    let bidderId: string;

    beforeAll(async () => {
      bidderId = await createBidder(email, true);

      for (let i = 0; i < 5; i++) {
        await prisma.bidderRecoveryToken.create({
          data: { bidderId, tokenHash: `${String(i).repeat(64)}`, expiresAt: new Date(Date.now() + 60_000) },
        });
      }

      await backdate(bidderId, 600);
    });

    it('issues nothing and sends nothing', async () => {
      await usecase.execute({ email });

      expect(await prisma.bidderRecoveryToken.count({ where: { bidderId } })).toBe(5);
      expect(sent).toHaveLength(0);
    });
  });

  describe('when the bidder has no saved card', () => {
    it('issues nothing and sends nothing', async () => {
      const bidderId = await createBidder('nocard@example.com', false);

      await usecase.execute({ email: 'nocard@example.com' });

      expect(await prisma.bidderRecoveryToken.count({ where: { bidderId } })).toBe(0);
      expect(sent).toHaveLength(0);
    });
  });

  describe('when no bidder has the email', () => {
    it('issues nothing and sends nothing', async () => {
      await usecase.execute({ email: 'ghost@example.com' });

      expect(sent).toHaveLength(0);
      expect(await prisma.bidder.count({ where: { email: 'ghost@example.com' } })).toBe(0);
    });
  });
});
