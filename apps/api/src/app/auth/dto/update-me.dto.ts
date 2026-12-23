import { ApiPropertyOptional } from '@nestjs/swagger';
import { LOCALES, type Locale } from '@ledger-ai/shared/models';
import { IsIn, IsOptional, IsTimeZone, MaxLength } from 'class-validator';

/** Settings saved in the account: any of them, the rest stay as they are. */
export class UpdateMeDto {
  @ApiPropertyOptional({ enum: LOCALES, example: 'uk' })
  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;

  @ApiPropertyOptional({
    example: 'Europe/Kyiv',
    description: 'IANA time zone: where months begin in the summaries',
  })
  @IsOptional()
  @MaxLength(64)
  @IsTimeZone()
  timeZone?: string;
}
