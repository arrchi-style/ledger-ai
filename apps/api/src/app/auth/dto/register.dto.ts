import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LOCALES, type Locale } from '@ledger-ai/shared/models';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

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

  /** The language of the confirmation mail; English when absent. */
  @ApiPropertyOptional({ enum: LOCALES })
  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;

  /** The Cloudflare Turnstile token; required when the deploy has a CAPTCHA (GET /auth/config). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  captchaToken?: string;
}
