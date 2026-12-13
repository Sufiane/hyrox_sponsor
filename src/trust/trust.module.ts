import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../staff-auth/staff-auth.module';
import { StaffStrikeController } from './staff-strike.controller';
import { StrikeDb } from './strike.db';
import { TrustScoreEventDb } from './trust-score-event.db';
import { TrustService } from './trust.service';
import { ReverseStrikeModule } from './usecases/reverse-strike/reverse-strike.module';

@Module({
  imports: [StaffAuthModule, ReverseStrikeModule],
  controllers: [StaffStrikeController],
  providers: [TrustService, StrikeDb, TrustScoreEventDb],
  exports: [TrustService],
})
export class TrustModule {}
