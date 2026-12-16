import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StaffAuthModule } from '../staff-auth/staff-auth.module';
import { TokenPurgeService } from './token-purge.service';
import { TokenPurgeTask } from './token-purge.task';

@Module({
  imports: [AuthModule, StaffAuthModule],
  providers: [TokenPurgeService, TokenPurgeTask],
})
export class TokenPurgeModule {}
