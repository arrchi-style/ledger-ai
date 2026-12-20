import { ApiProperty } from '@nestjs/swagger';
import { LOCALES, type Locale } from '@ledger-ai/shared/models';
import { IsIn } from 'class-validator';

export class UpdateMeDto {
  @ApiProperty({ enum: LOCALES, example: 'uk' })
  @IsIn(LOCALES)
  locale!: Locale;
}
