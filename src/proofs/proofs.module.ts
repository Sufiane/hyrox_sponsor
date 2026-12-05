import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AthleteProofController } from './athlete-proof.controller';
import { SponsorshipProofDb } from './sponsorship-proof.db';
import { SponsorshipProofService } from './sponsorship-proof.service';
import { SubmitProofModule } from './usecases/submit-proof/submit-proof.module';

@Module({
  imports: [AuthModule, SubmitProofModule],
  controllers: [AthleteProofController],
  providers: [SponsorshipProofService, SponsorshipProofDb],
  exports: [SponsorshipProofService],
})
export class ProofsModule {}
