import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export const MIN_PASSWORD_LENGTH = 10;

export class RegisterDto {
  @ApiProperty({ example: 'me@example.com' })
  @IsEmail()
  email!: string;

  // Length over complexity rules (NIST 800-63B). The cap keeps scrypt work bounded.
  @ApiProperty({ minLength: MIN_PASSWORD_LENGTH })
  @IsString()
  @MinLength(MIN_PASSWORD_LENGTH)
  @MaxLength(200)
  password!: string;
}
