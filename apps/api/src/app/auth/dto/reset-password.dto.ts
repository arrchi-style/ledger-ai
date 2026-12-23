import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { MIN_PASSWORD_LENGTH } from './register.dto';

export class ResetPasswordDto {
  /** From the link in the reset mail. */
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  token!: string;

  /** The same rules as at sign-up. */
  @ApiProperty({ minLength: MIN_PASSWORD_LENGTH })
  @IsString()
  @MinLength(MIN_PASSWORD_LENGTH)
  @MaxLength(200)
  password!: string;
}
