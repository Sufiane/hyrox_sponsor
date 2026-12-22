import { Logger } from '@nestjs/common';
import type { MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AthleteRow } from '../athletes/athlete.db';
import { AthleteDb } from '../athletes/athlete.db';
import { ConflictError, ForbiddenError, NotFoundError } from '../common/domain-error';
import type { AthleteId } from '../common/ids';
import { StripeUnavailableError } from '../common/stripe-errors';
import type { StripeConnectAccountId } from '../common/stripe-ids';
import { StripeGateway, type ConnectAccountSnapshot } from '../stripe/stripe-gateway';
import type { PayoutHoldsResponse } from './dto/payout-holds-response';
import { ConnectService } from './connect.service';
import { ListPayoutHoldsUsecase } from './usecases/list-payout-holds/list-payout-holds.usecase';

const athleteId = 'athlete-1' as AthleteId;
const createdAccount = 'acct_created' as StripeConnectAccountId;
const storedAccount = 'acct_stored' as StripeConnectAccountId;
const expiresAt = new Date('2026-11-10T12:05:00Z');
const link = { url: 'https://connect.stripe.test/setup/abc', expiresAt };

function athleteRow(overrides: Partial<AthleteRow> = {}): AthleteRow {
  return {
    id: athleteId,
    email: 'jamie@example.com',
    isAdult: true,
    isBanned: false,
    emailVerifiedAt: new Date(),
    stripeConnectAccountId: null,
    stripeConnectDetailsSubmitted: false,
    stripeConnectPayoutsEnabled: false,
    stripeConnectRequirementsDue: null,
    stripeConnectSyncedAt: new Date(),
    ...overrides,
  } as AthleteRow;
}

function snapshot(id: StripeConnectAccountId): ConnectAccountSnapshot {
  return {
    id,
    detailsSubmitted: false,
    payoutsEnabled: false,
    transfersActive: false,
    requirementsDue: [],
    disabledReason: null,
  };
}

describe('ConnectService', () => {
  let athletes: DeepMockProxy<AthleteDb>;
  let gateway: DeepMockProxy<StripeGateway>;
  let listPayoutHolds: DeepMockProxy<ListPayoutHoldsUsecase>;
  let service: ConnectService;
  let error: MockInstance;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    athletes = mockDeep<AthleteDb>();
    gateway = mockDeep<StripeGateway>();
    listPayoutHolds = mockDeep<ListPayoutHoldsUsecase>();
    gateway.createOnboardingLink.mockResolvedValue(link);
    service = new ConnectService(athletes, gateway, listPayoutHolds);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('listPayoutHolds', () => {
    describe('when called', () => {
      it('delegates to the usecase with the athlete id and the current time', async () => {
        const response: PayoutHoldsResponse = { payoutStatus: 'NOT_STARTED', holds: [] };

        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-22T10:00:00.000Z'));
        listPayoutHolds.execute.mockResolvedValue(response);

        await expect(service.listPayoutHolds(athleteId)).resolves.toBe(response);
        expect(listPayoutHolds.execute).toHaveBeenCalledWith(athleteId, new Date('2026-12-22T10:00:00.000Z'));
        vi.useRealTimers();
      });
    });
  });

  describe('createOnboardingLink', () => {
    describe('when the athlete is missing', () => {
      it('throws athlete_not_found', async () => {
        athletes.findById.mockResolvedValue(null);

        await expect(service.createOnboardingLink(athleteId)).rejects.toThrow(new NotFoundError('athlete_not_found'));
        expect(gateway.createExpressAccount).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is banned', () => {
      it('throws athlete_banned', async () => {
        athletes.findById.mockResolvedValue(athleteRow({ isBanned: true }));

        await expect(service.createOnboardingLink(athleteId)).rejects.toThrow(new ForbiddenError('athlete_banned'));
        expect(gateway.createExpressAccount).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is not an attested adult', () => {
      it('throws athlete_not_adult', async () => {
        athletes.findById.mockResolvedValue(athleteRow({ isAdult: false }));

        await expect(service.createOnboardingLink(athleteId)).rejects.toThrow(new ForbiddenError('athlete_not_adult'));
        expect(gateway.createExpressAccount).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete email is not verified', () => {
      it('throws email_not_verified and makes zero gateway calls', async () => {
        athletes.findById.mockResolvedValue(athleteRow({ emailVerifiedAt: null }));

        await expect(service.createOnboardingLink(athleteId)).rejects.toThrow(new ForbiddenError('email_not_verified'));
        expect(gateway.createExpressAccount).not.toHaveBeenCalled();
        expect(gateway.createOnboardingLink).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete has no account yet', () => {
      beforeEach(() => {
        athletes.findById.mockResolvedValue(athleteRow());
        gateway.createExpressAccount.mockResolvedValue(snapshot(createdAccount));
      });

      describe('and the compare-and-set wins', () => {
        beforeEach(() => {
          athletes.setStripeConnectAccountIdIfUnset.mockResolvedValue(
            athleteRow({ stripeConnectAccountId: createdAccount }),
          );
        });

        it('creates the account with the athlete id and normalized email', async () => {
          await service.createOnboardingLink(athleteId);

          expect(gateway.createExpressAccount).toHaveBeenCalledWith({ athleteId, email: 'jamie@example.com' });
        });

        it('stores the created account id', async () => {
          await service.createOnboardingLink(athleteId);

          expect(athletes.setStripeConnectAccountIdIfUnset).toHaveBeenCalledWith(athleteId, createdAccount);
        });

        it('returns a link for the created account', async () => {
          await expect(service.createOnboardingLink(athleteId)).resolves.toEqual(link);
          expect(gateway.createOnboardingLink).toHaveBeenCalledWith(createdAccount);
        });
      });

      describe('and the compare-and-set loses the race', () => {
        beforeEach(() => {
          athletes.setStripeConnectAccountIdIfUnset.mockResolvedValue(null);
        });

        describe('and another request stored an id', () => {
          beforeEach(() => {
            athletes.findById
              .mockResolvedValueOnce(athleteRow())
              .mockResolvedValueOnce(athleteRow({ stripeConnectAccountId: storedAccount }));
          });

          it('returns a link for the stored account', async () => {
            await expect(service.createOnboardingLink(athleteId)).resolves.toEqual(link);
            expect(gateway.createOnboardingLink).toHaveBeenCalledWith(storedAccount);
          });

          it('logs the orphaned account at error level with a marker', async () => {
            await service.createOnboardingLink(athleteId);

            expect(error).toHaveBeenCalledWith(expect.stringContaining('[connect_account_orphaned]'));
          });
        });

        describe('and the athlete vanished', () => {
          beforeEach(() => {
            athletes.findById.mockResolvedValueOnce(athleteRow()).mockResolvedValueOnce(null);
          });

          it('throws athlete_not_found', async () => {
            await expect(service.createOnboardingLink(athleteId)).rejects.toThrow(
              new NotFoundError('athlete_not_found'),
            );
          });
        });

        describe('and no id is stored (taken by another athlete)', () => {
          beforeEach(() => {
            athletes.findById.mockResolvedValue(athleteRow());
          });

          it('throws connect_account_conflict without creating a link', async () => {
            await expect(service.createOnboardingLink(athleteId)).rejects.toThrow(
              new ConflictError('connect_account_conflict'),
            );
            expect(gateway.createOnboardingLink).not.toHaveBeenCalled();
          });
        });
      });
    });

    describe('when the athlete already has an account', () => {
      it.each([
        ['incomplete', {}],
        ['ready', { stripeConnectDetailsSubmitted: true, stripeConnectPayoutsEnabled: true }],
      ])('only creates a link when %s', async (_label, overrides) => {
        athletes.findById.mockResolvedValue(athleteRow({ stripeConnectAccountId: storedAccount, ...overrides }));

        await expect(service.createOnboardingLink(athleteId)).resolves.toEqual(link);
        expect(gateway.createExpressAccount).not.toHaveBeenCalled();
        expect(athletes.setStripeConnectAccountIdIfUnset).not.toHaveBeenCalled();
        expect(gateway.createOnboardingLink).toHaveBeenCalledWith(storedAccount);
      });
    });

    describe('when Stripe is unavailable creating the account', () => {
      it('propagates the error and stores nothing', async () => {
        athletes.findById.mockResolvedValue(athleteRow());
        gateway.createExpressAccount.mockRejectedValue(new StripeUnavailableError());

        await expect(service.createOnboardingLink(athleteId)).rejects.toThrow(StripeUnavailableError);
        expect(athletes.setStripeConnectAccountIdIfUnset).not.toHaveBeenCalled();
      });
    });
  });

  describe('getStatus', () => {
    describe('when the athlete is missing', () => {
      it('throws athlete_not_found', async () => {
        athletes.findById.mockResolvedValue(null);

        await expect(service.getStatus(athleteId)).rejects.toThrow(new NotFoundError('athlete_not_found'));
      });
    });

    describe.each([
      ['NOT_STARTED', {}],
      ['INCOMPLETE', { stripeConnectAccountId: storedAccount }],
      ['RESTRICTED', { stripeConnectAccountId: storedAccount, stripeConnectDetailsSubmitted: true }],
      [
        'READY',
        {
          stripeConnectAccountId: storedAccount,
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: true,
        },
      ],
    ])('when the athlete is %s', (expected, overrides) => {
      beforeEach(() => {
        athletes.findById.mockResolvedValue(athleteRow(overrides));
      });

      it('returns the derived status without calling Stripe', async () => {
        await expect(service.getStatus(athleteId)).resolves.toMatchObject({ status: expected });
        expect(gateway.retrieveAccount).not.toHaveBeenCalled();
        expect(gateway.createOnboardingLink).not.toHaveBeenCalled();
      });
    });

    describe('when requirements due were never synced', () => {
      it('returns null requirementsDue', async () => {
        athletes.findById.mockResolvedValue(athleteRow({ stripeConnectRequirementsDue: null }));

        await expect(service.getStatus(athleteId)).resolves.toEqual({ status: 'NOT_STARTED', requirementsDue: null });
      });
    });

    describe('when the stored requirements due are empty', () => {
      it('returns an empty requirementsDue', async () => {
        athletes.findById.mockResolvedValue(athleteRow({ stripeConnectRequirementsDue: [] }));

        await expect(service.getStatus(athleteId)).resolves.toEqual({ status: 'NOT_STARTED', requirementsDue: [] });
      });
    });

    describe('when requirements are stored', () => {
      it('returns them from the database', async () => {
        athletes.findById.mockResolvedValue(
          athleteRow({
            stripeConnectAccountId: storedAccount,
            stripeConnectRequirementsDue: ['external_account', 'individual.verification.document'],
          }),
        );

        await expect(service.getStatus(athleteId)).resolves.toEqual({
          status: 'INCOMPLETE',
          requirementsDue: ['external_account', 'individual.verification.document'],
        });
      });
    });
  });

  describe('getStatus self-heal', () => {
    describe('when an account is stored but never synced', () => {
      let warn: MockInstance;

      beforeEach(() => {
        warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        athletes.findByStripeConnectAccountId.mockResolvedValue(
          athleteRow({ stripeConnectAccountId: storedAccount, stripeConnectSyncedAt: null }),
        );
      });

      describe('and Stripe responds', () => {
        beforeEach(() => {
          athletes.findById
            .mockResolvedValueOnce(athleteRow({ stripeConnectAccountId: storedAccount, stripeConnectSyncedAt: null }))
            .mockResolvedValueOnce(
              athleteRow({
                stripeConnectAccountId: storedAccount,
                stripeConnectDetailsSubmitted: true,
                stripeConnectPayoutsEnabled: true,
                stripeConnectRequirementsDue: ['external_account'],
              }),
            );
          gateway.retrieveAccount.mockResolvedValue({
            ...snapshot(storedAccount),
            detailsSubmitted: true,
            payoutsEnabled: true,
            requirementsDue: ['external_account'],
          });
          athletes.updateConnectReadiness.mockResolvedValue(true);
        });

        it('syncs once and returns the refreshed status', async () => {
          await expect(service.getStatus(athleteId)).resolves.toEqual({
            status: 'READY',
            requirementsDue: ['external_account'],
          });
          expect(gateway.retrieveAccount).toHaveBeenCalledTimes(1);
          expect(gateway.retrieveAccount).toHaveBeenCalledWith(storedAccount);
          expect(athletes.updateConnectReadiness).toHaveBeenCalledTimes(1);
        });
      });

      describe('and the reload finds nothing', () => {
        beforeEach(() => {
          athletes.findById
            .mockResolvedValueOnce(athleteRow({ stripeConnectAccountId: storedAccount, stripeConnectSyncedAt: null }))
            .mockResolvedValueOnce(null);
          gateway.retrieveAccount.mockResolvedValue(snapshot(storedAccount));
          athletes.updateConnectReadiness.mockResolvedValue(true);
        });

        it('returns the status from the first row', async () => {
          await expect(service.getStatus(athleteId)).resolves.toMatchObject({ status: 'INCOMPLETE' });
        });
      });

      describe('and Stripe is unavailable', () => {
        beforeEach(() => {
          athletes.findById.mockResolvedValue(
            athleteRow({ stripeConnectAccountId: storedAccount, stripeConnectSyncedAt: null }),
          );
          gateway.retrieveAccount.mockRejectedValue(new StripeUnavailableError());
        });

        it('returns the stored status and warns', async () => {
          await expect(service.getStatus(athleteId)).resolves.toMatchObject({ status: 'INCOMPLETE' });
          expect(warn).toHaveBeenCalledWith(expect.stringContaining('connect_status_sync_failed'));
          expect(warn).toHaveBeenCalledWith(expect.stringContaining(athleteId));
        });
      });

      describe('and the sync fails with an unexpected error', () => {
        beforeEach(() => {
          athletes.findById.mockResolvedValue(
            athleteRow({ stripeConnectAccountId: storedAccount, stripeConnectSyncedAt: null }),
          );
          gateway.retrieveAccount.mockRejectedValue(new Error('boom'));
        });

        it('rethrows', async () => {
          await expect(service.getStatus(athleteId)).rejects.toThrow('boom');
        });
      });
    });

    describe('when no account is stored', () => {
      beforeEach(() => {
        athletes.findById.mockResolvedValue(athleteRow({ stripeConnectSyncedAt: null }));
      });

      it('does not call Stripe', async () => {
        await expect(service.getStatus(athleteId)).resolves.toMatchObject({ status: 'NOT_STARTED' });
        expect(gateway.retrieveAccount).not.toHaveBeenCalled();
      });
    });

    describe('when already synced', () => {
      beforeEach(() => {
        athletes.findById.mockResolvedValue(athleteRow({ stripeConnectAccountId: storedAccount }));
      });

      it('does not call Stripe', async () => {
        await service.getStatus(athleteId);

        expect(gateway.retrieveAccount).not.toHaveBeenCalled();
      });
    });
  });

  describe('syncReadiness', () => {
    const syncNow = new Date('2026-11-02T10:00:00Z');
    const readyAccount: ConnectAccountSnapshot = {
      ...snapshot(storedAccount),
      detailsSubmitted: true,
      payoutsEnabled: true,
      requirementsDue: ['external_account'],
    };

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(syncNow);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    describe('when no athlete has the account', () => {
      it('warns and neither calls Stripe nor writes', async () => {
        const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        athletes.findByStripeConnectAccountId.mockResolvedValue(null);

        await expect(service.syncReadiness(storedAccount)).resolves.toBeUndefined();

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('acct_stored'));
        expect(gateway.retrieveAccount).not.toHaveBeenCalled();
        expect(athletes.updateConnectReadiness).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is known', () => {
      beforeEach(() => {
        athletes.findByStripeConnectAccountId.mockResolvedValue(athleteRow());
        athletes.updateConnectReadiness.mockResolvedValue(true);
      });

      it('writes the current Stripe state with the time the sync started', async () => {
        gateway.retrieveAccount.mockImplementation(async () => {
          vi.setSystemTime(new Date('2026-11-02T10:00:05Z'));

          return readyAccount;
        });

        await service.syncReadiness(storedAccount);

        expect(athletes.updateConnectReadiness).toHaveBeenCalledWith(athleteId, {
          detailsSubmitted: true,
          payoutsEnabled: true,
          requirementsDue: ['external_account'],
          syncedAt: syncNow,
        });
      });

      describe('when the write is not applied', () => {
        it('resolves without error', async () => {
          gateway.retrieveAccount.mockResolvedValue(readyAccount);
          athletes.updateConnectReadiness.mockResolvedValue(false);

          await expect(service.syncReadiness(storedAccount)).resolves.toBeUndefined();
        });
      });

      describe('when Stripe retrieve fails', () => {
        it('propagates the error and writes nothing', async () => {
          gateway.retrieveAccount.mockRejectedValue(new Error('stripe down'));

          await expect(service.syncReadiness(storedAccount)).rejects.toThrow('stripe down');

          expect(athletes.updateConnectReadiness).not.toHaveBeenCalled();
        });
      });
    });
  });
});
