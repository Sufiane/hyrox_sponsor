import { Module } from '@nestjs/common';
import { StripeModule } from '../../../stripe/stripe.module';
import { PaymentRecoveryTokenModule } from '../../payment-recovery-token.module';
import { OpenPaymentRecoveryUsecase } from './open-payment-recovery.usecase';
import { OpenPaymentRecoveryUsecaseDb } from './open-payment-recovery.usecase.db';

@Module({
  imports: [StripeModule, PaymentRecoveryTokenModule],
  providers: [OpenPaymentRecoveryUsecase, OpenPaymentRecoveryUsecaseDb],
  exports: [OpenPaymentRecoveryUsecase],
})
export class OpenPaymentRecoveryModule {}
