import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../common/domain-error';
import type { DisputeId } from '../common/ids';
import { StaffGuard } from '../staff-auth/staff.guard';
import type { DisputeIdParamsDto } from './dto/dispute-id-params.dto';
import type { ResolveDisputeDto } from './dto/resolve-dispute.dto';
import { DisputeService, type AwaitingArbitrationList } from './dispute.service';
import type { DisputeDetail } from './dispute.db';
import { StaffDisputeController } from './staff-dispute.controller';

describe('StaffDisputeController', () => {
  const disputeId = 'dispute-1' as DisputeId;
  const params = { disputeId } as DisputeIdParamsDto;
  let service: DeepMockProxy<DisputeService>;
  let controller: StaffDisputeController;

  beforeEach(() => {
    service = mockDeep<DisputeService>();
    controller = new StaffDisputeController(service);
  });

  describe('class metadata', () => {
    it('applies StaffGuard at class level', () => {
      const guards = Reflect.getMetadata('__guards__', StaffDisputeController) as unknown[];

      expect(guards).toContain(StaffGuard);
    });

    it('responds 204 for claim', () => {
      const status = Reflect.getMetadata('__httpCode__', StaffDisputeController.prototype.claim) as number;

      expect(status).toBe(204);
    });

    it('responds 204 for refund', () => {
      const status = Reflect.getMetadata('__httpCode__', StaffDisputeController.prototype.refund) as number;

      expect(status).toBe(204);
    });

    it('responds 204 for uphold', () => {
      const status = Reflect.getMetadata('__httpCode__', StaffDisputeController.prototype.uphold) as number;

      expect(status).toBe(204);
    });

    it('sets Cache-Control no-store on the queue route', () => {
      const headers = Reflect.getMetadata('__headers__', StaffDisputeController.prototype.listAwaitingArbitration) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });

    it('sets Cache-Control no-store on the detail route', () => {
      const headers = Reflect.getMetadata('__headers__', StaffDisputeController.prototype.getDetail) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });
  });

  describe('listAwaitingArbitration', () => {
    it('returns the service result', async () => {
      const result = { items: [{ disputeId }], pendingTotal: 1 };
      service.listAwaitingArbitration.mockResolvedValue(result as unknown as AwaitingArbitrationList);

      await expect(controller.listAwaitingArbitration()).resolves.toBe(result);
    });
  });

  describe('getDetail', () => {
    describe('when the dispute exists', () => {
      it('returns the detail', async () => {
        const detail = { dispute: { id: disputeId } };
        service.getDetail.mockResolvedValue(detail as unknown as DisputeDetail);

        await expect(controller.getDetail(params)).resolves.toBe(detail);
        expect(service.getDetail).toHaveBeenCalledWith(disputeId);
      });
    });

    describe('when the dispute is missing', () => {
      it('propagates the error', async () => {
        service.getDetail.mockRejectedValue(new NotFoundError('dispute_not_found'));

        await expect(controller.getDetail(params)).rejects.toThrow('dispute_not_found');
      });
    });
  });

  describe('claim', () => {
    describe('when the dispute is claimable', () => {
      it('delegates and resolves undefined', async () => {
        service.claim.mockResolvedValue(undefined);

        await expect(controller.claim(params)).resolves.toBeUndefined();
        expect(service.claim).toHaveBeenCalledWith(disputeId);
      });
    });

    describe('when the dispute is resolved', () => {
      it('propagates the conflict', async () => {
        service.claim.mockRejectedValue(new ConflictError('dispute_already_resolved'));

        await expect(controller.claim(params)).rejects.toThrow('dispute_already_resolved');
      });
    });
  });

  describe('refund', () => {
    describe('when the dispute is actionable', () => {
      it('delegates a REFUND decision with no notes and resolves undefined', async () => {
        service.resolve.mockResolvedValue(undefined);

        await expect(controller.refund(params, {} as ResolveDisputeDto)).resolves.toBeUndefined();
        expect(service.resolve).toHaveBeenCalledWith({ disputeId, decision: 'REFUND', resolutionNotes: null });
      });

      it('passes the resolution notes through', async () => {
        service.resolve.mockResolvedValue(undefined);

        await controller.refund(params, { resolutionNotes: 'refunded' } as ResolveDisputeDto);

        expect(service.resolve).toHaveBeenCalledWith({ disputeId, decision: 'REFUND', resolutionNotes: 'refunded' });
      });
    });

    describe('when the dispute is resolved', () => {
      it('propagates the conflict', async () => {
        service.resolve.mockRejectedValue(new ConflictError('dispute_already_resolved'));

        await expect(controller.refund(params, {} as ResolveDisputeDto)).rejects.toThrow('dispute_already_resolved');
      });
    });
  });

  describe('uphold', () => {
    describe('when the dispute is actionable', () => {
      it('delegates an UPHOLD decision with the notes and resolves undefined', async () => {
        service.resolve.mockResolvedValue(undefined);

        await expect(
          controller.uphold(params, { resolutionNotes: 'proof checks out' } as ResolveDisputeDto),
        ).resolves.toBeUndefined();
        expect(service.resolve).toHaveBeenCalledWith({
          disputeId,
          decision: 'UPHOLD',
          resolutionNotes: 'proof checks out',
        });
      });
    });

    describe('when the dispute is resolved', () => {
      it('propagates the conflict', async () => {
        service.resolve.mockRejectedValue(new ConflictError('dispute_already_resolved'));

        await expect(controller.uphold(params, {} as ResolveDisputeDto)).rejects.toThrow('dispute_already_resolved');
      });
    });
  });
});
