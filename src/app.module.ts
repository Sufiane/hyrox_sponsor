import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AthletesModule } from './athletes/athletes.module';
import { AthleteProfileModule } from './athlete-profile/athlete-profile.module';
import { BiddersModule } from './bidders/bidders.module';
import { BidderStrikesModule } from './bidders/bidder-strikes.module';
import { BidderPortalModule } from './bidder-portal/bidder-portal.module';
import { ZonesModule } from './zones/zones.module';
import { RacesModule } from './races/races.module';
import { AuctionsModule } from './auctions/auctions.module';
import { BidsModule } from './bids/bids.module';
import { EscrowModule } from './escrow/escrow.module';
import { ProofsModule } from './proofs/proofs.module';
import { DisputesModule } from './disputes/disputes.module';
import { TrustModule } from './trust/trust.module';
import { RaceResultsModule } from './race-results/race-results.module';
import { PublicAthletesModule } from './public-athletes/public-athletes.module';
import { PublicResultsModule } from './public-results/public-results.module';
import { PublicAuctionsModule } from './public-auctions/public-auctions.module';
import { AuthModule } from './auth/auth.module';
import { StaffAuthModule } from './staff-auth/staff-auth.module';
import { StaffAuditModule } from './staff-audit/staff-audit.module';
import { StripeModule } from './stripe/stripe.module';
import { ConnectModule } from './connect/connect.module';
import { ReconcileReadinessModule } from './connect/usecases/reconcile-readiness/reconcile-readiness.module';
import { HealthModule } from './health/health.module';
import { JobHealthModule } from './job-health/job-health.module';
import { TokenPurgeModule } from './token-purge/token-purge.module';
import { DomainErrorFilter } from './common/domain-error.filter';
import { ObservabilityModule } from './observability/observability.module';
import { UnhandledExceptionFilter } from './observability/unhandled-exception.filter';
import { validateEnv } from './config/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ScheduleModule.forRoot(),
    ObservabilityModule,
    PrismaModule,
    AthletesModule,
    AthleteProfileModule,
    BiddersModule,
    BidderStrikesModule,
    BidderPortalModule,
    ZonesModule,
    RacesModule,
    RaceResultsModule,
    PublicAthletesModule,
    PublicResultsModule,
    PublicAuctionsModule,
    AuctionsModule,
    BidsModule,
    EscrowModule,
    ProofsModule,
    DisputesModule,
    TrustModule,
    AuthModule,
    StaffAuthModule,
    StaffAuditModule,
    StripeModule,
    ConnectModule,
    ReconcileReadinessModule,
    HealthModule,
    JobHealthModule,
    TokenPurgeModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Nest checks later-registered global filters first, so the catch-all must come before the specific one.
    { provide: APP_FILTER, useClass: UnhandledExceptionFilter },
    { provide: APP_FILTER, useClass: DomainErrorFilter },
  ],
})
export class AppModule {}
