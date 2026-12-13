import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StaffAuthModule } from '../staff-auth/staff-auth.module';
import { AthleteTrustController } from './athlete-trust.controller';
import { PublicAthleteTrustController } from './public-athlete-trust.controller';
import { StaffStrikeController } from './staff-strike.controller';
import { StrikeDb } from './strike.db';
import { TrustScoreService } from './trust-score.service';
import { TrustSignalsDb } from './trust-signals.db';
import { TrustService } from './trust.service';
import { ReverseStrikeModule } from './usecases/reverse-strike/reverse-strike.module';

@Module({
  imports: [AuthModule, StaffAuthModule, ReverseStrikeModule],
  controllers: [StaffStrikeController, AthleteTrustController, PublicAthleteTrustController],
  providers: [TrustService, StrikeDb, TrustScoreService, TrustSignalsDb],
  exports: [TrustService, TrustScoreService],
})
export class TrustModule {}
