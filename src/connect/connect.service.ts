import { Injectable, Logger } from '@nestjs/common';
import { AthleteDb, type AthleteRow } from '../athletes/athlete.db';
import { ConflictError, ForbiddenError, NotFoundError } from '../common/domain-error';
import { normalizeEmail } from '../common/email';
import type { AthleteId } from '../common/ids';
import type { StripeConnectAccountId } from '../common/stripe-ids';
import { StripeMisconfiguredError, StripeRejectedError, StripeUnavailableError } from '../common/stripe-errors';
import { StripeGateway, type OnboardingLink } from '../stripe/stripe-gateway';
import { connectStatus } from './connect-status';
import type { ConnectStatusResponse } from './dto/connect-status-response';
import type { PayoutHoldsResponse } from './dto/payout-holds-response';
import { ListPayoutHoldsUsecase } from './usecases/list-payout-holds/list-payout-holds.usecase';

function isStripeGatewayError(
  error: unknown,
): error is StripeUnavailableError | StripeMisconfiguredError | StripeRejectedError {
  return (
    error instanceof StripeUnavailableError ||
    error instanceof StripeMisconfiguredError ||
    error instanceof StripeRejectedError
  );
}

@Injectable()
export class ConnectService {
  private readonly logger = new Logger(ConnectService.name);

  constructor(
    private readonly athletes: AthleteDb,
    private readonly gateway: StripeGateway,
    private readonly listPayoutHoldsUsecase: ListPayoutHoldsUsecase,
  ) {}

  async createOnboardingLink(athleteId: AthleteId): Promise<OnboardingLink> {
    const athlete = await this.loadEligibleAthlete(athleteId);
    const accountId = athlete.stripeConnectAccountId ?? (await this.provisionAccount(athlete));

    return this.gateway.createOnboardingLink(accountId);
  }

  async syncReadiness(accountId: StripeConnectAccountId): Promise<void> {
    const athlete = await this.athletes.findByStripeConnectAccountId(accountId);

    if (!athlete) {
      this.logger.warn(`No athlete for Connect account ${accountId}`);

      return;
    }

    const syncedAt = new Date();
    const snapshot = await this.gateway.retrieveAccount(accountId);
    const applied = await this.athletes.updateConnectReadiness(athlete.id, {
      detailsSubmitted: snapshot.detailsSubmitted,
      payoutsEnabled: snapshot.payoutsEnabled,
      requirementsDue: snapshot.requirementsDue,
      syncedAt,
    });

    if (!applied) {
      this.logger.debug(`Readiness for athlete ${athlete.id} not written: a newer sync exists or athlete is gone`);
    }
  }

  async getStatus(athleteId: AthleteId): Promise<ConnectStatusResponse> {
    const loaded = await this.requireAthlete(athleteId);
    const athlete = await this.syncIfNeverSynced(loaded);

    return { status: connectStatus(athlete), requirementsDue: athlete.stripeConnectRequirementsDue };
  }

  listPayoutHolds(athleteId: AthleteId): Promise<PayoutHoldsResponse> {
    return this.listPayoutHoldsUsecase.execute(athleteId, new Date());
  }

  private async syncIfNeverSynced(athlete: AthleteRow): Promise<AthleteRow> {
    if (athlete.stripeConnectAccountId == null || athlete.stripeConnectSyncedAt != null) {
      return athlete;
    }

    try {
      await this.syncReadiness(athlete.stripeConnectAccountId);
    } catch (error) {
      if (!isStripeGatewayError(error)) {
        throw error;
      }

      this.logger.warn(`connect_status_sync_failed athlete=${athlete.id} reason=${error.message}`);

      return athlete;
    }

    return (await this.athletes.findById(athlete.id)) ?? athlete;
  }

  private async requireAthlete(athleteId: AthleteId): Promise<AthleteRow> {
    const athlete = await this.athletes.findById(athleteId);

    if (!athlete) {
      this.logger.warn(`Athlete ${athleteId} not found`);

      throw new NotFoundError('athlete_not_found');
    }

    return athlete;
  }

  private async loadEligibleAthlete(athleteId: AthleteId): Promise<AthleteRow> {
    const athlete = await this.requireAthlete(athleteId);

    if (athlete.isBanned) {
      this.logger.warn(`Athlete ${athleteId} is banned and cannot start Connect onboarding`);

      throw new ForbiddenError('athlete_banned');
    }

    if (!athlete.isAdult) {
      this.logger.warn(`Athlete ${athleteId} is not an attested adult and cannot start Connect onboarding`);

      throw new ForbiddenError('athlete_not_adult');
    }

    if (athlete.emailVerifiedAt == null) {
      this.logger.warn(`Athlete ${athleteId} has not verified their email and cannot start Connect onboarding`);

      throw new ForbiddenError('email_not_verified');
    }

    return athlete;
  }

  private async provisionAccount(athlete: AthleteRow): Promise<StripeConnectAccountId> {
    const snapshot = await this.gateway.createExpressAccount({
      athleteId: athlete.id,
      email: normalizeEmail(athlete.email),
    });
    const stored = await this.athletes.setStripeConnectAccountIdIfUnset(athlete.id, snapshot.id);

    if (stored?.stripeConnectAccountId != null) {
      return stored.stripeConnectAccountId;
    }

    return this.storedAccountIdAfterLostRace(athlete.id, snapshot.id);
  }

  private async storedAccountIdAfterLostRace(
    athleteId: AthleteId,
    createdAccountId: StripeConnectAccountId,
  ): Promise<StripeConnectAccountId> {
    const current = await this.requireAthlete(athleteId);

    if (current.stripeConnectAccountId == null) {
      this.logger.error(`Connect account ${createdAccountId} could not be stored for athlete ${athleteId}`);

      throw new ConflictError('connect_account_conflict');
    }

    if (current.stripeConnectAccountId !== createdAccountId) {
      this.logger.error(
        `[connect_account_orphaned] Athlete ${athleteId} lost the Connect account race: using ${current.stripeConnectAccountId}, ${createdAccountId} is orphaned`,
      );
    }

    return current.stripeConnectAccountId;
  }
}
