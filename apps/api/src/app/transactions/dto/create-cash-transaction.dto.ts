import { ApiProperty } from '@nestjs/swagger';
import { CATEGORY_IDS, type CategoryId } from '@ledger-ai/shared/models';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MoneyDto } from './money.dto';

/** Manual cash entry. Bank transactions arrive via statement import, not this endpoint. */
export class CreateCashTransactionDto {
  @ApiProperty({ example: '2026-12-15T10:30:00Z' })
  @IsISO8601({ strict: true })
  bookedAt!: string;

  @ApiProperty({ example: 'Farmers market' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  description!: string;

  // Nested object: @Type picks the class, @ValidateNested runs its validators.
  @ApiProperty({ type: MoneyDto })
  @ValidateNested()
  @Type(() => MoneyDto)
  amount!: MoneyDto;

  @ApiProperty({ enum: CATEGORY_IDS, example: 'groceries' })
  @IsIn(CATEGORY_IDS)
  category!: CategoryId;
}
