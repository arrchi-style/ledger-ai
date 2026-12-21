import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class VerifyEmailDto {
  /** From the link in the confirmation mail. */
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  token!: string;
}
