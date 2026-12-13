import { Body, Controller, Header, Headers, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { toBidderTokenResponse, type BidderTokenResponse } from './bidder-token-response';
import { BidderService } from './bidder.service';
import { CreateSetupIntentDto } from './dto/create-setup-intent.dto';
import { RedeemBidderRecoveryDto } from './dto/redeem-bidder-recovery.dto';
import { RequestBidderRecoveryDto } from './dto/request-bidder-recovery.dto';
import { ReissueBidderTokenDto } from './dto/reissue-bidder-token.dto';
import { toRecoveryRequestResponse, type RecoveryRequestResponse } from './recovery-request-response';
import { toSetupIntentResponse, type SetupIntentResponse } from './setup-intent-response';

const SETUP_INTENT_LIMIT = { default: { limit: 10, ttl: 60_000 } };
const TOKEN_REISSUE_LIMIT = { default: { limit: 10, ttl: 60_000 } };
const RECOVERY_REQUEST_LIMIT = { default: { limit: 5, ttl: 60_000 } };
const RECOVERY_REDEMPTION_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller('bidders')
export class BidderController {
  constructor(private readonly service: BidderService) {}

  @Post('setup-intents')
  @Throttle(SETUP_INTENT_LIMIT)
  @Header('Cache-Control', 'no-store')
  async createSetupIntent(
    @Body() body: CreateSetupIntentDto,
    @Headers('x-bidder-token') bidderToken: string | undefined,
  ): Promise<SetupIntentResponse> {
    const result = await this.service.createPaymentSetup({ email: body.email, bidderToken });

    return toSetupIntentResponse(result);
  }

  @Post('tokens')
  @Throttle(TOKEN_REISSUE_LIMIT)
  @Header('Cache-Control', 'no-store')
  async reissueToken(
    @Body() body: ReissueBidderTokenDto,
    @Headers('x-bidder-token') bidderToken: string | undefined,
  ): Promise<BidderTokenResponse> {
    const result = await this.service.reissueToken({
      bidderToken,
      setupIntentClientSecret: body.setupIntentClientSecret,
    });

    return toBidderTokenResponse(result);
  }

  @Post('recovery-requests')
  @HttpCode(202)
  @Throttle(RECOVERY_REQUEST_LIMIT)
  @Header('Cache-Control', 'no-store')
  async requestRecovery(@Body() body: RequestBidderRecoveryDto): Promise<RecoveryRequestResponse> {
    await this.service.requestRecovery({ email: body.email });

    return toRecoveryRequestResponse();
  }

  @Post('recovery-redemptions')
  @Throttle(RECOVERY_REDEMPTION_LIMIT)
  @Header('Cache-Control', 'no-store')
  async redeemRecovery(@Body() body: RedeemBidderRecoveryDto): Promise<BidderTokenResponse> {
    const result = await this.service.redeemRecovery({ token: body.token });

    return toBidderTokenResponse(result);
  }
}
