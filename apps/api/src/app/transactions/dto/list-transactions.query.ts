import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CATEGORY_IDS,
  DISPLAY_CURRENCIES,
  MONTH_KEY_PATTERN,
  SOURCE_IDS,
  type CategoryId,
  type DisplayCurrency,
  type MonthKey,
  type SourceId,
} from '@ledger-ai/shared/models';
import { Transform, Type } from 'class-transformer';
import {
  IsTimeZone,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  IsUUID,
} from 'class-validator';

/**
 * The period: one month (`month`), or `from` … `to`, both included (a year is 2025-01 … 2025-12).
 * Neither: all time. Combinations that make no sense are refused by the service with 400.
 */
export class PeriodQuery {
  @ApiPropertyOptional({
    example: '2026-12',
    description: 'YYYY-MM: one month, short for from = to',
  })
  @IsOptional()
  @Matches(MONTH_KEY_PATTERN, { message: 'month must be YYYY-MM' })
  month?: MonthKey;

  @ApiPropertyOptional({ example: '2025-01', description: 'YYYY-MM, included' })
  @IsOptional()
  @Matches(MONTH_KEY_PATTERN, { message: 'from must be YYYY-MM' })
  from?: MonthKey;

  @ApiPropertyOptional({ example: '2025-12', description: 'YYYY-MM, included' })
  @IsOptional()
  @Matches(MONTH_KEY_PATTERN, { message: 'to must be YYYY-MM' })
  to?: MonthKey;

  @ApiPropertyOptional({
    example: 'Europe/Kyiv',
    description:
      'IANA time zone whose calendar months the period means; default UTC',
  })
  @IsOptional()
  @MaxLength(64)
  @IsTimeZone()
  tz?: string;
}

/** Only the zone: the months that have data, in the user's calendar. */
export class TimeZoneQuery {
  @ApiPropertyOptional({ example: 'Europe/Kyiv', description: 'Default UTC' })
  @IsOptional()
  @MaxLength(64)
  @IsTimeZone()
  tz?: string;
}

/** Typeahead for the search box. */
export class MerchantsQuery {
  @ApiProperty({ example: 'sil', minLength: 2 })
  @IsString()
  @MinLength(2) // one letter matches half the table: not a useful suggestion
  @MaxLength(100)
  query!: string;
}

/** Exact description, for "apply to all N rows" in the row editor. */
export class DescriptionCountQuery {
  @ApiProperty({ example: 'Silpo' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description!: string;
}

/** Mirrors TransactionFilter from shared models. Query params arrive as strings. */
export class FilterQuery extends PeriodQuery {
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

  // ?wallets=<uuid>,<uuid>: rows of these wallets only.
  @ApiPropertyOptional({
    description: 'Comma-separated wallet ids; empty = all',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.split(',').filter(Boolean) : value,
  )
  @IsUUID('all', { each: true })
  wallets: string[] = [];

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

  @ApiPropertyOptional({
    enum: DISPLAY_CURRENCIES,
    default: 'UAH',
    description:
      'Amounts and sums in this currency, at each booking day’s NBU rate',
  })
  @IsOptional()
  @IsIn(DISPLAY_CURRENCIES)
  displayCurrency: DisplayCurrency = 'UAH';
}

/** The feed: the filter plus pagination. */
export class ListTransactionsQuery extends FilterQuery {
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
