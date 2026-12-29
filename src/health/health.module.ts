import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthDb } from './health.db';
import { HealthService } from './health.service';

@Module({
  controllers: [HealthController],
  providers: [HealthService, HealthDb],
})
export class HealthModule {}
