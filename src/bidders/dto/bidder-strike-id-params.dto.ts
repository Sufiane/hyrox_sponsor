import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';
import { bidderStrikeId, type BidderStrikeId } from '../../common/ids';

export class BidderStrikeIdParamsDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? bidderStrikeId(value) : value))
  @IsString()
  strikeId!: BidderStrikeId;
}
