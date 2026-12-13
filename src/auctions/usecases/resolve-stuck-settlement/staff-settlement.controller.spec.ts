import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError } from '../../../common/domain-error';
import type { AuctionId, StaffId } from '../../../common/ids';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import { StaffGuard } from '../../../staff-auth/staff.guard';
import type { AdoptChargeDto } from './dto/adopt-charge.dto';
import type { SettlementParamsDto } from './dto/settlement-params.dto';
import { ResolveStuckSettlementUsecase } from './resolve-stuck-settlement.usecase';
import { StaffSettlementController } from './staff-settlement.controller';

describe('StaffSettlementController', () => {
  const staffId = 'staff-1' as StaffId;
  const auctionId = 'auction-1' as AuctionId;
  const params = { auctionId } as SettlementParamsDto;
  const body = { paymentIntentId: stripePaymentIntentId('pi_1') } as AdoptChargeDto;
  let usecase: DeepMockProxy<ResolveStuckSettlementUsecase>;
  let controller: StaffSettlementController;

  beforeEach(() => {
    usecase = mockDeep<ResolveStuckSettlementUsecase>();
    usecase.fail.mockResolvedValue(undefined);
    usecase.adopt.mockResolvedValue(undefined);
    controller = new StaffSettlementController(usecase);
  });

  describe('class metadata', () => {
    it('applies StaffGuard at class level', () => {
      const guards = Reflect.getMetadata('__guards__', StaffSettlementController) as unknown[];

      expect(guards).toContain(StaffGuard);
    });

    it('responds 204 for failPayment', () => {
      const status = Reflect.getMetadata('__httpCode__', StaffSettlementController.prototype.failPayment) as number;

      expect(status).toBe(204);
    });

    it('routes failPayment to POST :auctionId/fail-payment under staff/settlements', () => {
      const path = Reflect.getMetadata('path', StaffSettlementController.prototype.failPayment) as string;
      const prefix = Reflect.getMetadata('path', StaffSettlementController) as string;

      expect([prefix, path]).toEqual(['staff/settlements', ':auctionId/fail-payment']);
    });

    it('responds 204 for adoptCharge', () => {
      const status = Reflect.getMetadata('__httpCode__', StaffSettlementController.prototype.adoptCharge) as number;

      expect(status).toBe(204);
    });

    it('routes adoptCharge to POST :auctionId/adopt-charge under staff/settlements', () => {
      const path = Reflect.getMetadata('path', StaffSettlementController.prototype.adoptCharge) as string;
      const prefix = Reflect.getMetadata('path', StaffSettlementController) as string;

      expect([prefix, path]).toEqual(['staff/settlements', ':auctionId/adopt-charge']);
    });
  });

  describe('failPayment', () => {
    describe('when the request is valid', () => {
      it('fails the payment with the guard staff id and resolves undefined', async () => {
        await expect(controller.failPayment(staffId, params)).resolves.toBeUndefined();

        expect(usecase.fail).toHaveBeenCalledWith(auctionId, staffId, expect.any(Date));
      });
    });

    describe('when the usecase refuses', () => {
      it('propagates the conflict', async () => {
        usecase.fail.mockRejectedValue(new ConflictError('settlement_busy'));

        await expect(controller.failPayment(staffId, params)).rejects.toThrow('settlement_busy');
      });
    });
  });

  describe('adoptCharge', () => {
    describe('when the request is valid', () => {
      it('adopts the charge with the guard staff id and resolves undefined', async () => {
        await expect(controller.adoptCharge(staffId, params, body)).resolves.toBeUndefined();

        expect(usecase.adopt).toHaveBeenCalledWith(auctionId, body.paymentIntentId, staffId, expect.any(Date));
      });
    });

    describe('when the usecase refuses', () => {
      it('propagates the conflict', async () => {
        usecase.adopt.mockRejectedValue(new ConflictError('charge_not_adoptable'));

        await expect(controller.adoptCharge(staffId, params, body)).rejects.toThrow('charge_not_adoptable');
      });
    });
  });
});
