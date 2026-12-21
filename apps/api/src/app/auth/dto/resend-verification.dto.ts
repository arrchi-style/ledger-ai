import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LOCALES, type Locale } from '@ledger-ai/shared/models';
import { IsEmail, IsIn, IsOptional } from 'class-validator';

export class ResendVerificationDto {
  @ApiProperty({ example: 'me@example.com' })
  @IsEmail()
  email!: string;

  /** The language of the mail; English when absent. */
  @ApiPropertyOptional({ enum: LOCALES })
  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}
