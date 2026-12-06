import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createValidationPipe } from '../common/validation-pipe';
import { PrismaService } from '../prisma/prisma.service';
import { ProofsModule } from './proofs.module';

type RouteEntry = { method: string; path: string };

type RouteLayer = {
  handle?: { stack?: unknown[] };
  route?: { methods?: Record<string, boolean>; path?: string };
};

type StackHolder = {
  _router?: { stack?: unknown[] };
  router?: { stack?: unknown[] };
  stack?: unknown[];
};

function configValue(name: string): string | number {
  if (name.endsWith('_SECONDS')) {
    return 900;
  }

  return 'test-value';
}

function testConfig(): ConfigService {
  return {
    get: (name: string): string | number => configValue(name),
  } as unknown as ConfigService;
}

function pushRoute(routes: RouteEntry[], method: string, path: string): void {
  if (method === 'head') {
    return;
  }

  routes.push({ method: method.toUpperCase(), path });
}

function collectRoutes(handle: unknown, prefix: string, routes: RouteEntry[]): void {
  const holder = handle as StackHolder | null | undefined;
  const stack = (holder?.stack ?? holder?.router?.stack ?? holder?._router?.stack ?? []) as unknown[];

  for (const layer of stack) {
    const typedLayer = layer as RouteLayer;

    if (typedLayer.route !== undefined) {
      const path = prefix + (typedLayer.route.path ?? '');

      for (const method of Object.keys(typedLayer.route.methods ?? {})) {
        pushRoute(routes, method, path);
      }

      continue;
    }

    if (typedLayer.handle !== undefined) {
      collectRoutes(typedLayer.handle, prefix, routes);
    }
  }
}

function routeTable(app: NestExpressApplication): RouteEntry[] {
  const adapter = app.getHttpAdapter() as unknown as { getInstance: () => unknown };
  const routes: RouteEntry[] = [];

  collectRoutes(adapter.getInstance(), '', routes);

  return routes;
}

async function startApp(): Promise<{ app: NestExpressApplication; baseUrl: string }> {
  const moduleRef = await Test.createTestingModule({
    imports: [MockConfigModule, MockPrismaModule, ProofsModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();

  app.useGlobalPipes(createValidationPipe());
  await app.listen(0);

  return { app, baseUrl: await app.getUrl() };
}

@Global()
@Module({
  providers: [{ provide: ConfigService, useFactory: (): ConfigService => testConfig() }],
  exports: [ConfigService],
})
class MockConfigModule {}

@Global()
@Module({
  providers: [{ provide: PrismaService, useValue: {} as unknown as PrismaService }],
  exports: [PrismaService],
})
class MockPrismaModule {}

describe('ProofsModule', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeEach(async () => {
    ({ app, baseUrl } = await startApp());
  });

  afterEach(async () => {
    await app.close();
  });

  describe('when the route table is inspected', () => {
    it('exposes the four staff/proofs routes', () => {
      const routes = routeTable(app);
      const staffRoutes = routes.filter((route) => route.path.startsWith('/staff/proofs'));

      expect(staffRoutes).toContainEqual({ method: 'GET', path: '/staff/proofs/awaiting-review' });
      expect(staffRoutes).toContainEqual({ method: 'GET', path: '/staff/proofs/:auctionId/media-url' });
      expect(staffRoutes).toContainEqual({ method: 'POST', path: '/staff/proofs/:auctionId/approve' });
      expect(staffRoutes).toContainEqual({ method: 'POST', path: '/staff/proofs/:auctionId/reject' });
      expect(staffRoutes).toHaveLength(4);
    });
  });

  describe('when a request is unauthenticated', () => {
    it('responds 401 with invalid_token', async () => {
      const response = await fetch(`${baseUrl}/staff/proofs/awaiting-review`);
      const body = (await response.json()) as { message?: string };

      expect(response.status).toBe(401);
      expect(body.message).toBe('invalid_token');
    });
  });
});
