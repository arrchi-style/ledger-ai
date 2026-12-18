import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CATEGORY_IDS,
  type CategoryId,
  type SaveRuleRequest,
} from '@ledger-ai/shared/models';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/** A rule: rows with exactly this description get this category and/or own-transfer flag. */
export class SaveRuleDto implements SaveRuleRequest {
  @ApiProperty({ example: 'To the "Bike" jar' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description!: string;

  @ApiPropertyOptional({ enum: CATEGORY_IDS })
  @IsOptional()
  @IsIn(CATEGORY_IDS)
  category?: CategoryId;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isTransfer?: boolean;
}
