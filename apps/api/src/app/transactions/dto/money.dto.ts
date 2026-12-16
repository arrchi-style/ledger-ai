import { ApiProperty } from '@nestjs/swagger';
import { CURRENCIES, type CurrencyCode } from '@ledger-ai/shared/models';
import { IsIn, IsInt, NotEquals } from 'class-validator';

export class MoneyDto {
  // Minor units (kopecks/cents) as an integer: floats are rejected (0.1 + 0.2 !== 0.3).
  @ApiProperty({ example: -64000, description: 'Integer minor units; negative = money out' })
  @IsInt()
  @NotEquals(0)
  amountMinor!: number;

  @ApiProperty({ enum: CURRENCIES, example: 'UAH' })
  @IsIn(CURRENCIES)
  currency!: CurrencyCode;
}
