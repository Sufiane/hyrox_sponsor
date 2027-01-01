import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../storage/storage.module';
import { AthleteExportController } from './athlete-export.controller';
import { AthleteExportDb } from './athlete-export.db';
import { AthleteExportService } from './athlete-export.service';

@Module({
  imports: [AuthModule, StorageModule],
  controllers: [AthleteExportController],
  providers: [AthleteExportService, AthleteExportDb],
})
export class AthleteExportModule {}
