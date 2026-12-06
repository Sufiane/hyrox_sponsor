import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';
import { disputeId, type DisputeId } from '../../common/ids';

export class DisputeIdParamsDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? disputeId(value) : value))
  @IsString()
  disputeId!: DisputeId;
}
