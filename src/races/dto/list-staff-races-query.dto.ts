import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

function parseBooleanString({ value }: { value: unknown }): unknown {
  if (value === 'true') {
    return true;
  }

  return value === 'false' ? false : value;
}

export class ListStaffRacesQueryDto {
  @IsOptional()
  @Transform(parseBooleanString)
  @IsBoolean()
  includeArchived?: boolean;
}
