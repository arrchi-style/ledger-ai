import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LOCALES, type Locale } from '@ledger-ai/shared/models';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class ForgotPasswordDto {
  @ApiProperty({ example: 'me@example.com' })
  @IsEmail()
  email!: string;

  /** The language of the mail; English when absent. */
  @ApiPropertyOptional({ enum: LOCALES })
  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;

  /** The Cloudflare Turnstile token, as for sign-up: this route sends mail to any address. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  captchaToken?: string;
}
