import { Module } from '@nestjs/common';
import { ConnectReadinessTask } from '../../connect-readiness.task';
import { ConnectModule } from '../../connect.module';
import { ReconcileReadinessUsecase } from './reconcile-readiness.usecase';
import { ReconcileReadinessUsecaseDb } from './reconcile-readiness.usecase.db';

@Module({
  imports: [ConnectModule],
  providers: [ReconcileReadinessUsecase, ReconcileReadinessUsecaseDb, ConnectReadinessTask],
})
export class ReconcileReadinessModule {}
