import { IsString, Length } from 'class-validator';

export class ConfirmProofDto {
  @IsString()
  @Length(1, 200)
  key!: string;
}
