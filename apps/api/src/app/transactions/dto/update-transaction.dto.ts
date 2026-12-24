import { ApiPropertyOptional } from '@nestjs/swagger';
import { CATEGORY_IDS, type CategoryId } from '@ledger-ai/shared/models';
import { IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';

/**
 * What a user may change on any transaction: re-categorize it, mark it as a transfer between
 * own accounts, or move it to another wallet of its source. Amount, date and source come from
 * the bank statement and stay immutable.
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

  /** Null takes the row out of its wallet. */
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  walletId?: string | null;
}
