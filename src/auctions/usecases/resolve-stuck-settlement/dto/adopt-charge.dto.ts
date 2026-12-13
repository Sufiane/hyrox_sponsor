import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../../../../common/stripe-ids';

export class AdoptChargeDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? stripePaymentIntentId(value) : value))
  @IsString()
  paymentIntentId!: StripePaymentIntentId;
}
