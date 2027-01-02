import { Module } from '@nestjs/common';
import { AlertingModule } from '../alerting/alerting.module';
import { JobHealthDb } from './job-health.db';
import { JobHealthService } from './job-health.service';
import { JobHealthTask } from './job-health.task';

@Module({
  imports: [AlertingModule],
  providers: [JobHealthService, JobHealthDb, JobHealthTask],
})
export class JobHealthModule {}
