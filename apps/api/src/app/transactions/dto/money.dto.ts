import { ApiProperty } from '@nestjs/swagger';
import {
  KNOWN_CURRENCIES,
  MAX_CASH_AMOUNT_MINOR,
  type KnownCurrency,
} from '@ledger-ai/shared/models';
import { IsIn, IsInt, Max, Min, NotEquals } from 'class-validator';

export class MoneyDto {
  // Minor units (kopecks/cents) as an integer: floats are rejected (0.1 + 0.2 !== 0.3).
  @ApiProperty({
    example: -64000,
    description: 'Integer minor units; negative = money out',
  })
  @IsInt()
  @NotEquals(0)
  // The UAH amount is stored as INT (±21 million hryvnias): a cap far below that, in any currency.
  @Min(-MAX_CASH_AMOUNT_MINOR)
  @Max(MAX_CASH_AMOUNT_MINOR)
  amountMinor!: number;

  @ApiProperty({ enum: KNOWN_CURRENCIES, example: 'UAH' })
  // Cash entries only in currencies we have a rate for; imports bring any ISO code.
  @IsIn(KNOWN_CURRENCIES)
  currency!: KnownCurrency;
}
