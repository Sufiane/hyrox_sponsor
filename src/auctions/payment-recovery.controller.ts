import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuctionService } from './auction.service';
import { OpenPaymentRecoveryDto } from './dto/open-payment-recovery.dto';
import { toPaymentRecoveryResponse, type PaymentRecoveryResponse } from './payment-recovery-response';

const SESSION_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller('payment-recoveries')
export class PaymentRecoveryController {
  constructor(private readonly service: AuctionService) {}

  @Post('session')
  @HttpCode(200)
  @Throttle(SESSION_LIMIT)
  @Header('Cache-Control', 'no-store')
  async openSession(@Body() body: OpenPaymentRecoveryDto): Promise<PaymentRecoveryResponse> {
    const session = await this.service.openPaymentRecovery(body.token, new Date());

    return toPaymentRecoveryResponse(session);
  }
}
