import { Module } from '@nestjs/common';
import { JobHealthDb } from './job-health.db';
import { JobHealthService } from './job-health.service';
import { JobHealthTask } from './job-health.task';

@Module({
  providers: [JobHealthService, JobHealthDb, JobHealthTask],
})
export class JobHealthModule {}
