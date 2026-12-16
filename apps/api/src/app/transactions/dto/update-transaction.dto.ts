import { ApiPropertyOptional } from '@nestjs/swagger';
import { CATEGORY_IDS, type CategoryId } from '@ledger-ai/shared/models';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';

/**
 * What a user may change on any transaction: re-categorize it or mark it as
 * a transfer between own accounts. Amount, date and source come from the bank
 * statement and stay immutable.
 */
export class UpdateTransactionDto {
  @ApiPropertyOptional({ enum: CATEGORY_IDS })
  @IsOptional()
  @IsIn(CATEGORY_IDS)
  category?: CategoryId;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isTransfer?: boolean;
}
