import { ApiProperty } from '@nestjs/swagger';
import { KNOWN_CURRENCIES, type KnownCurrency } from '@ledger-ai/shared/models';
import { IsIn, IsInt, NotEquals } from 'class-validator';

export class MoneyDto {
  // Minor units (kopecks/cents) as an integer: floats are rejected (0.1 + 0.2 !== 0.3).
  @ApiProperty({
    example: -64000,
    description: 'Integer minor units; negative = money out',
  })
  @IsInt()
  @NotEquals(0)
  amountMinor!: number;

  @ApiProperty({ enum: KNOWN_CURRENCIES, example: 'UAH' })
  // Cash entries only in currencies we have a rate for; imports bring any ISO code.
  @IsIn(KNOWN_CURRENCIES)
  currency!: KnownCurrency;
}
