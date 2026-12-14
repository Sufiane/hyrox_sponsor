import { InternalServerErrorException, Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { mock, type MockProxy } from 'vitest-mock-extended';
import type { EnvironmentVariables } from '../../config/env.validation';
import { InvalidValueError } from '../../common/domain-error';
import { STRIPE_API_VERSION } from '../stripe-api-version';
import type { StripeEvent, StripeGateway } from '../stripe-gateway';
import type { StripeEventHandler } from './stripe-event-handler';
import type { StripeWebhookEventDb } from './stripe-webhook-event.db';
import { StripeEventHandlerRegistry } from './stripe-event-handler-registry';
import { StripeWebhookService } from './stripe-webhook.service';

const rawBody = Buffer.from('{"id":"evt_1"}');
const event: StripeEvent = {
  id: 'evt_1',
  type: 'account.updated',
  created: new Date('2026-11-01T09:00:00Z'),
  accountId: null,
  livemode: false,
  apiVersion: STRIPE_API_VERSION,
  data: {},
};

describe('StripeWebhookService', () => {
  let gateway: MockProxy<StripeGateway>;
  let db: MockProxy<StripeWebhookEventDb>;
  let handler: MockProxy<StripeEventHandler>;
  let debug: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;
  let stripeMode: 'test' | 'live';

  function versionWarnings(): unknown[][] {
    return warn.mock.calls.filter((call: unknown[]) => String(call[0]).includes('stripe_event_api_version_mismatch'));
  }

  function build(handlers: readonly StripeEventHandler[]): StripeWebhookService {
    const registry = new StripeEventHandlerRegistry();

    for (const registered of handlers) {
      registry.register(registered);
    }

    const config = { get: (): string => stripeMode } as unknown as ConfigService<EnvironmentVariables, true>;

    return new StripeWebhookService(gateway, db, registry, config);
  }

  beforeEach(() => {
    stripeMode = 'test';
    gateway = mock<StripeGateway>();
    db = mock<StripeWebhookEventDb>();
    handler = mock<StripeEventHandler>();
    gateway.constructWebhookEvent.mockReturnValue(event);
    handler.handles.mockReturnValue(true);
    handler.handle.mockResolvedValue(undefined);
    db.markProcessed.mockResolvedValue(undefined);
    db.claim.mockResolvedValue(true);
    db.release.mockResolvedValue(undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    debug = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when the event is valid and new', () => {
    beforeEach(() => {
      db.insertIfNew.mockResolvedValue(true);
    });

    it('verifies on the given channel, records, claims, dispatches and marks processed', async () => {
      await build([handler]).receive({ rawBody, signature: 'sig', channel: 'connect' });

      expect(gateway.constructWebhookEvent).toHaveBeenCalledWith(rawBody, 'sig', 'connect');
      expect(db.insertIfNew).toHaveBeenCalledWith({ id: 'evt_1', type: 'account.updated', channel: 'connect' });
      expect(db.claim).toHaveBeenCalledWith('evt_1', expect.any(Date));
      expect(handler.handle).toHaveBeenCalledWith(event);
      expect(db.markProcessed).toHaveBeenCalledWith('evt_1', expect.any(Date));
    });

    it('does not dispatch to handlers that do not handle the type', async () => {
      handler.handles.mockReturnValue(false);

      await build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(handler.handle).not.toHaveBeenCalled();
    });
  });

  describe('when the event livemode disagrees with STRIPE_MODE', () => {
    beforeEach(() => {
      stripeMode = 'live';
      db.insertIfNew.mockResolvedValue(true);
    });

    it('returns without inserting, claiming or dispatching', async () => {
      await expect(
        build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' }),
      ).resolves.toBeUndefined();

      expect(db.insertIfNew).not.toHaveBeenCalled();
      expect(db.claim).not.toHaveBeenCalled();
      expect(handler.handle).not.toHaveBeenCalled();
    });

    it('warns with the event id and type', async () => {
      await build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('stripe_event_mode_mismatch'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('evt_1'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('account.updated'));
    });
  });

  describe('when the event livemode matches a live STRIPE_MODE', () => {
    it('dispatches', async () => {
      stripeMode = 'live';
      gateway.constructWebhookEvent.mockReturnValue({ ...event, livemode: true });
      db.insertIfNew.mockResolvedValue(true);

      await build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(handler.handle).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the event api version differs', () => {
    beforeEach(() => {
      gateway.constructWebhookEvent.mockImplementation(() => ({ ...event, apiVersion: '2020-01-01' }));
      db.insertIfNew.mockResolvedValue(true);
    });

    it('dispatches and warns once across two events', async () => {
      const service = build([handler]);

      await service.receive({ rawBody, signature: 'sig', channel: 'platform' });
      await service.receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(handler.handle).toHaveBeenCalledTimes(2);
      expect(versionWarnings()).toHaveLength(1);
    });

    it('warns again for a different version', async () => {
      const service = build([handler]);

      await service.receive({ rawBody, signature: 'sig', channel: 'platform' });
      gateway.constructWebhookEvent.mockImplementation(() => ({ ...event, apiVersion: '2021-01-01' }));
      await service.receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(versionWarnings()).toHaveLength(2);
    });
  });

  describe('when the event api version is null', () => {
    it('dispatches without warning about the version', async () => {
      gateway.constructWebhookEvent.mockReturnValue({ ...event, apiVersion: null });
      db.insertIfNew.mockResolvedValue(true);

      await build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(handler.handle).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('stripe_event_api_version_mismatch'));
    });
  });

  describe('when no handler matches', () => {
    it('marks the event processed and logs at debug', async () => {
      db.insertIfNew.mockResolvedValue(true);

      await build([]).receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(db.markProcessed).toHaveBeenCalledWith('evt_1', expect.any(Date));
      expect(debug).toHaveBeenCalledWith(expect.stringContaining('evt_1'));
    });
  });

  describe('when the claim fails because the event is processed or in flight', () => {
    beforeEach(() => {
      db.insertIfNew.mockResolvedValue(false);
      db.claim.mockResolvedValue(false);
    });

    it('does not dispatch or mark processed and resolves', async () => {
      await expect(
        build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' }),
      ).resolves.toBeUndefined();

      expect(handler.handle).not.toHaveBeenCalled();
      expect(db.markProcessed).not.toHaveBeenCalled();
      expect(debug).toHaveBeenCalledWith(expect.stringContaining('in flight or done'));
    });
  });

  describe('when a redelivery claims a previously failed event', () => {
    it('dispatches and marks processed', async () => {
      db.insertIfNew.mockResolvedValue(false);

      await build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(handler.handle).toHaveBeenCalledTimes(1);
      expect(db.markProcessed).toHaveBeenCalledWith('evt_1', expect.any(Date));
    });
  });

  describe('when the signature is invalid', () => {
    it('propagates stripe_signature_invalid without recording', async () => {
      gateway.constructWebhookEvent.mockImplementation(() => {
        throw new InvalidValueError('stripe_signature_invalid');
      });

      await expect(build([handler]).receive({ rawBody, signature: 'bad', channel: 'platform' })).rejects.toMatchObject({
        code: 'stripe_signature_invalid',
      });

      expect(db.insertIfNew).not.toHaveBeenCalled();
    });
  });

  describe('when the signature header or raw body is missing', () => {
    it.each([
      ['signature', { rawBody, signature: undefined }],
      ['signature is empty', { rawBody, signature: '' }],
      ['raw body', { rawBody: undefined, signature: 'sig' }],
    ])('rejects with stripe_signature_invalid for missing %s', async (_label, input) => {
      await expect(build([handler]).receive({ ...input, channel: 'platform' })).rejects.toMatchObject({
        code: 'stripe_signature_invalid',
      });

      expect(gateway.constructWebhookEvent).not.toHaveBeenCalled();
      expect(db.insertIfNew).not.toHaveBeenCalled();
    });
  });

  describe('when a handler throws', () => {
    beforeEach(() => {
      db.insertIfNew.mockResolvedValue(true);
      handler.handle.mockRejectedValue(new Error('boom'));
    });

    it('throws a 500 and leaves the row unprocessed', async () => {
      await expect(build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' })).rejects.toThrow(
        InternalServerErrorException,
      );

      expect(db.markProcessed).not.toHaveBeenCalled();
    });

    it('releases the claim so a retry can re-claim', async () => {
      await expect(build([handler]).receive({ rawBody, signature: 'sig', channel: 'platform' })).rejects.toThrow();

      expect(db.release).toHaveBeenCalledWith('evt_1');
    });

    it('re-dispatches on the next delivery', async () => {
      const service = build([handler]);

      await expect(service.receive({ rawBody, signature: 'sig', channel: 'platform' })).rejects.toThrow();

      db.insertIfNew.mockResolvedValue(false);
      handler.handle.mockResolvedValue(undefined);

      await service.receive({ rawBody, signature: 'sig', channel: 'platform' });

      expect(handler.handle).toHaveBeenCalledTimes(2);
      expect(db.markProcessed).toHaveBeenCalledTimes(1);
    });
  });
});
