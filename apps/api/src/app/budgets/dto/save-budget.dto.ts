import { ApiProperty } from '@nestjs/swagger';
import {
  DISPLAY_CURRENCIES,
  MAX_BUDGET_MINOR,
  MONTH_KEY_PATTERN,
  type DisplayCurrency,
  type MonthKey,
} from '@ledger-ai/shared/models';
import { IsIn, IsInt, Matches, Max, Min } from 'class-validator';

/** The path of PUT/DELETE /budgets/:fromMonth. */
export class BudgetMonthParam {
  @ApiProperty({ example: '2026-12', description: 'YYYY-MM' })
  @Matches(MONTH_KEY_PATTERN, { message: 'fromMonth must be YYYY-MM' })
  fromMonth!: MonthKey;
}

export class SaveBudgetDto {
  @ApiProperty({
    example: 3_000_000,
    description: 'Positive integer minor units of `currency`',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_BUDGET_MINOR)
  amountMinor!: number;

  @ApiProperty({ enum: DISPLAY_CURRENCIES, example: 'UAH' })
  @IsIn(DISPLAY_CURRENCIES)
  currency!: DisplayCurrency;
}
