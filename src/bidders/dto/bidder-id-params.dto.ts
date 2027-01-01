import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';
import { bidderId, type BidderId } from '../../common/ids';

export class BidderIdParamsDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? bidderId(value) : value))
  @IsString()
  bidderId!: BidderId;
}
