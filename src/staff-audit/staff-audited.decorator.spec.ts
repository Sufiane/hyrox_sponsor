import { Controller, Post } from '@nestjs/common';
import { STAFF_AUDITED_KEY, StaffAudited } from './staff-audited.decorator';

@Controller('probe')
class ProbeController {
  @Post(':id/act')
  @StaffAudited({ action: 'probe.act', targetType: 'probe', targetParam: 'id', bodyFields: ['reason'] })
  audited(): void {}

  @Post()
  @StaffAudited({ action: 'probe.create', targetType: 'probe', targetResponseField: 'id' })
  created(): void {}

  @Post(':id/skip')
  plain(): void {}
}

describe('StaffAudited', () => {
  describe('when a handler is decorated', () => {
    it('stores the options as route metadata', () => {
      const options = Reflect.getMetadata(STAFF_AUDITED_KEY, ProbeController.prototype.audited) as unknown;

      expect(options).toEqual({
        action: 'probe.act',
        targetType: 'probe',
        targetParam: 'id',
        bodyFields: ['reason'],
      });
    });
  });

  describe('when the target comes from the response body', () => {
    it('stores the response field instead of a param', () => {
      const options = Reflect.getMetadata(STAFF_AUDITED_KEY, ProbeController.prototype.created) as unknown;

      expect(options).toEqual({ action: 'probe.create', targetType: 'probe', targetResponseField: 'id' });
    });
  });

  describe('when a handler is not decorated', () => {
    it('stores no metadata', () => {
      expect(Reflect.getMetadata(STAFF_AUDITED_KEY, ProbeController.prototype.plain)).toBeUndefined();
    });
  });
});
