import type { PaymentRecoverySession } from './usecases/open-payment-recovery/open-payment-recovery.usecase';

export type PaymentRecoveryResponse = {
  amountCents: number;
  zone: string;
  raceName: string;
  deadlineAt: string;
  clientSecret: string;
  paymentMethodId: string;
};

export function toPaymentRecoveryResponse(session: PaymentRecoverySession): PaymentRecoveryResponse {
  return {
    amountCents: session.amountCents,
    zone: session.zone,
    raceName: session.raceName,
    deadlineAt: session.deadlineAt.toISOString(),
    clientSecret: session.clientSecret,
    paymentMethodId: session.paymentMethodId,
  };
}
