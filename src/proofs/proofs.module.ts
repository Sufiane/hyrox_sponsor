import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StaffAuthModule } from '../staff-auth/staff-auth.module';
import { StorageModule } from '../storage/storage.module';
import { AthleteProofController } from './athlete-proof.controller';
import { SponsorshipProofDb } from './sponsorship-proof.db';
import { SponsorshipProofService } from './sponsorship-proof.service';
import { StaffProofReviewController } from './staff-proof-review.controller';
import { ReviewProofModule } from './usecases/review-proof/review-proof.module';
import { SubmitProofModule } from './usecases/submit-proof/submit-proof.module';

@Module({
  imports: [AuthModule, StaffAuthModule, SubmitProofModule, ReviewProofModule, StorageModule],
  controllers: [AthleteProofController, StaffProofReviewController],
  providers: [SponsorshipProofService, SponsorshipProofDb],
  exports: [SponsorshipProofService],
})
export class ProofsModule {}
