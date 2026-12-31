import { IsEmail, MaxLength } from 'class-validator';

export class StaffPasswordResetRequestDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
