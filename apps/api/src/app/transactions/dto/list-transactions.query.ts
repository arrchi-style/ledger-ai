import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CATEGORY_IDS,
  SOURCE_IDS,
  type CategoryId,
  type MonthKey,
  type SourceId,
} from '@ledger-ai/shared/models';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Month only, for the summary endpoint. */
export class MonthQuery {
  @ApiPropertyOptional({ example: '2026-12', description: 'YYYY-MM' })
  @IsOptional()
  @Matches(MONTH_PATTERN, { message: 'month must be YYYY-MM' })
  month?: MonthKey;
}

/** Typeahead for the search box. */
export class MerchantsQuery {
  @ApiProperty({ example: 'sil', minLength: 2 })
  @IsString()
  @MinLength(2) // one letter matches half the table: not a useful suggestion
  @MaxLength(100)
  query!: string;
}

/** Mirrors TransactionFilter from shared models, plus pagination. Query params arrive as strings. */
export class ListTransactionsQuery extends MonthQuery {
  // ?sources=monobank,wise  →  ['monobank', 'wise']
  @ApiPropertyOptional({
    example: 'monobank,wise',
    description: 'Comma-separated; empty = all',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.split(',').filter(Boolean) : value,
  )
  @IsIn(SOURCE_IDS, { each: true })
  sources: SourceId[] = [];

  @ApiPropertyOptional({ enum: [...CATEGORY_IDS, 'all'], default: 'all' })
  @IsOptional()
  @IsIn([...CATEGORY_IDS, 'all'])
  category: CategoryId | 'all' = 'all';

  @ApiPropertyOptional({
    example: 'silpo',
    description: 'Case-insensitive match on description',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query = '';

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit = 50;
}
