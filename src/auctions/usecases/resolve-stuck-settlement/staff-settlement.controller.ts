import { Body, Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { StaffId } from '../../../common/ids';
import { CurrentStaffId } from '../../../staff-auth/current-staff-id.decorator';
import { StaffGuard } from '../../../staff-auth/staff.guard';
import { StaffAudited } from '../../../staff-audit/staff-audited.decorator';
import { AdoptChargeDto } from './dto/adopt-charge.dto';
import { SettlementParamsDto } from './dto/settlement-params.dto';
import { ResolveStuckSettlementUsecase } from './resolve-stuck-settlement.usecase';

@Controller('staff/settlements')
@UseGuards(StaffGuard)
export class StaffSettlementController {
  constructor(private readonly usecase: ResolveStuckSettlementUsecase) {}

  @StaffAudited({ action: 'settlement.fail_payment', targetType: 'auction', targetParam: 'auctionId' })
  @Post(':auctionId/fail-payment')
  @HttpCode(204)
  failPayment(@CurrentStaffId() staffId: StaffId, @Param() params: SettlementParamsDto): Promise<void> {
    return this.usecase.fail(params.auctionId, staffId, new Date());
  }

  @StaffAudited({ action: 'settlement.adopt_charge', targetType: 'auction', targetParam: 'auctionId' })
  @Post(':auctionId/adopt-charge')
  @HttpCode(204)
  adoptCharge(
    @CurrentStaffId() staffId: StaffId,
    @Param() params: SettlementParamsDto,
    @Body() body: AdoptChargeDto,
  ): Promise<void> {
    return this.usecase.adopt(params.auctionId, body.paymentIntentId, staffId, new Date());
  }
}
