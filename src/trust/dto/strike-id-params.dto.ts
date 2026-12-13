import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';
import { strikeId, type StrikeId } from '../../common/ids';

export class StrikeIdParamsDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? strikeId(value) : value))
  @IsString()
  strikeId!: StrikeId;
}
